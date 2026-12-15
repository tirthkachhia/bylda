-- A prior summary job can be failed or stale even after the transcript was
-- independently reviewed. Use the current verified source for the review queue.
create function public.coaching_review_state(c public.calls) returns text
language sql stable set search_path=public,pg_temp as $$
 select coalesce((
  select case when coalesce((r.coverage->>'withheld')::int,0)=0 then 'complete' else 'partial' end
  from coaching_canonical_runs r
  join lateral (select * from call_transcripts t where t.call_id=c.id and t.organization_id=c.organization_id
    order by created_at desc,id desc limit 1) t on t.id=r.transcript_id
  where r.call_id=c.id and r.organization_id=c.organization_id and r.rep_id is not distinct from c.rep_id
   and r.rule_version='canonical-v1' and r.coverage->>'complete'='true'
   and r.source_snapshot->>'transcript_text'=t.transcript_text
   and coalesce(t.structured_turns,'null'::jsonb)=coalesce(r.source_snapshot->'structured_turns','null'::jsonb)
  order by r.completed_at desc,r.id desc limit 1
 ),(
  select case when j.status='failed' then 'failed' when j.status in ('queued','processing') then 'processing' end
  from coaching_canonical_jobs j where j.organization_id=c.organization_id and j.call_id=c.id
 ),case when c.metadata->>'coaching_stage' in ('failed','analysis_failed') then 'failed'
        when c.metadata->>'coaching_stage' in ('queued','transcribing','transcribed','scoring','analyzing') then 'processing'
        else 'unmeasured' end)
$$;
revoke all on function public.coaching_review_state(public.calls) from public,anon,authenticated;

create or replace function public.coaching_canonical_call_profiles(p_org uuid,p_calls uuid[]) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare call uuid; key text; rows jsonb; result jsonb='[]'; sample jsonb;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_calls is null or cardinality(p_calls)>100 then raise exception 'Choose up to 100 conversations'; end if;
 if exists(select 1 from unnest(p_calls) id where not public.coaching_can_view_call(p_org,id)) then raise exception 'Conversation scope is not authorized' using errcode='42501'; end if;
 foreach call in array p_calls loop
  rows='[]';
  foreach key in array array['discovery','clarification','listening','next-step'] loop
   select jsonb_build_object('observed',count(*) filter(where observed),'eligible',count(*),'calls',count(distinct call_id),'rateAvailable',count(*)>0,'eventIds',coalesce(jsonb_agg(id),'[]'),
    'period',jsonb_build_object('start',min(call_occurred_at),'end',max(call_occurred_at),'label','This conversation')) into sample
   from coaching_current_canonical_observations where organization_id=p_org and call_id=call and behavior_key=key;
   rows=rows||jsonb_build_array(jsonb_build_object('behavior',key,'current',sample));
  end loop;
  result=result||jsonb_build_array(jsonb_build_object('callId',call,'rows',rows,'ruleVersion','canonical-v1',
   'reviewState',(select public.coaching_review_state(c) from calls c where c.id=call and c.organization_id=p_org),
   'runId',(select id from coaching_canonical_runs where organization_id=p_org and call_id=call order by completed_at desc,id desc limit 1),
   'status',(select status from coaching_canonical_jobs where organization_id=p_org and call_id=call)));
 end loop;
 return result;
end $$;

create or replace function public.coaching_review_calls(p_org uuid,p_since timestamptz,p_until timestamptz,
 p_rep uuid,p_behavior text,p_result text,p_search text,p_outcome text,p_order text)
returns setof public.calls language sql stable security definer set search_path=public,pg_temp as $$
 with eligible as materialized (
  select c.* from calls c where c.organization_id=p_org and coaching_can_view_call(p_org,c.id)
  and p_until>p_since and p_until-p_since<=interval '180 days'
  and coalesce(c.started_at,c.created_at)>=p_since and coalesce(c.started_at,c.created_at)<p_until
  and (p_rep is null or c.rep_id=p_rep)
  and (p_outcome is null or c.disposition=p_outcome)
  and (coalesce(trim(p_search),'')='' or c.id in(select id from coaching_search_calls(p_org,left(p_search,200))))
 ), findings as (
  select e.call_id,bool_or(not e.observed) missed,bool_or(e.observed) done
  from coaching_current_canonical_observations e join eligible c on e.call_id=c.id
  where e.organization_id=p_org and (p_behavior is null or e.behavior_key=p_behavior)
  group by e.call_id
 )
 select c.* from eligible c left join findings f on f.call_id=c.id
 left join lateral (select public.coaching_review_state(c) as state offset 0) review
 on p_result in ('Processing','Failed','No chance','Not enough evidence')
 where case p_result when 'Missed' then f.missed when 'Done' then f.done
  when 'No chance' then f.call_id is null and review.state='complete'
  when 'Not enough evidence' then f.call_id is null and review.state in ('partial','unmeasured')
  when 'Processing' then review.state='processing'
  when 'Failed' then review.state='failed'
  else p_behavior is null or f.call_id is not null end
 order by case when p_order='Worth reviewing' then case when f.missed then 0 when f.done then 1 else 2 end end,
 case when p_order='Oldest' then coalesce(c.started_at,c.created_at) end,
 coalesce(c.started_at,c.created_at) desc,c.id
$$;
