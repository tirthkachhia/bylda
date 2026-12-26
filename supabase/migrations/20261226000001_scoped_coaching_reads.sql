-- Filter by the caller's authorized call IDs BEFORE comparing the large
-- transcript snapshots. Preserve the latest *matching* run, including the
-- corrected occurrence time. Nothing in this helper is persisted or cached.
create or replace function public.coaching_verified_runs(p_org uuid, p_ids uuid[])
returns table(call_id uuid,run_id uuid,occurred timestamptz,review text,paired boolean)
language sql stable security invoker set search_path=public,pg_temp as $$
 select c.id,v.id,coalesce(c.started_at,v.call_occurred_at),
   case when coalesce((v.coverage->>'withheld')::int,0)=0 then 'complete' else 'partial' end,
   v.paired
 from calls c
 cross join lateral (
   select t.id,t.transcript_text,t.structured_turns from call_transcripts t
   where t.call_id=c.id and t.organization_id=p_org
   order by t.created_at desc,t.id desc limit 1
 ) t
 cross join lateral (
   select r.id,r.call_occurred_at,r.coverage,
     (r.source_snapshot->>'review_protocol' is not distinct from 'paired-turns-v2') paired
   from coaching_canonical_runs r
   where r.call_id=c.id and r.organization_id=p_org and r.transcript_id=t.id
     and r.rule_version='canonical-v1' and r.coverage->>'complete'='true'
     and r.rep_id is not distinct from c.rep_id
     and t.transcript_text=r.source_snapshot->>'transcript_text'
     and coalesce(t.structured_turns,'null'::jsonb)=coalesce(r.source_snapshot->'structured_turns','null'::jsonb)
   order by r.completed_at desc,r.id desc limit 1
 ) v
 where c.organization_id=p_org and c.id=any(p_ids) and not c.excluded_from_metrics
   and not exists(select from reps p where p.id=c.rep_id and p.excluded_from_metrics)
$$;
revoke all on function public.coaching_verified_runs(uuid,uuid[]) from public,anon,authenticated;

create or replace function public.coaching_canonical_call_profiles(p_org uuid,p_calls uuid[]) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_calls is null or cardinality(p_calls)>100 then raise exception 'Choose up to 100 conversations'; end if;
 if exists(select 1 from unnest(p_calls) id where not public.coaching_can_view_call(p_org,id)) then raise exception 'Conversation scope is not authorized' using errcode='42501'; end if;
 -- Aggregate all four behaviors in one scan. Retain empty rows, duplicate
 -- requests, caller ordering, and the job separate from review currency.
 with verified as materialized (select * from coaching_verified_runs(p_org,p_calls)),
 measured as (
  select e.call_id,e.behavior_key,count(*) n,count(*) filter(where e.observed) yes_count,
    jsonb_agg(e.id order by e.anchor) ids,min(v.occurred) occurred
  from verified v join coaching_canonical_observations e on e.organization_id=p_org and e.run_id=v.run_id and e.call_id=v.call_id
  where e.behavior_key<>'premature'
    and not exists(select from coaching_canonical_disputes d where d.event_id=e.id and d.status='rejected')
  group by e.call_id,e.behavior_key
 ), matrix as (
  select c.id,jsonb_agg(jsonb_build_object('behavior',k.name,'current',jsonb_build_object(
   'observed',coalesce(m.yes_count,0),'eligible',coalesce(m.n,0),'calls',case when m.n>0 then 1 else 0 end,
   'rateAvailable',m.n is not null,'eventIds',coalesce(m.ids,'[]'),
   'period',jsonb_build_object('start',m.occurred,'end',m.occurred,'label','This conversation')
  )) order by k.pos) as rows
  from calls c cross join unnest(array['discovery','clarification','listening','next-step']) with ordinality k(name,pos)
  left join measured m on m.call_id=c.id and m.behavior_key=k.name
  where c.organization_id=p_org and c.id=any(p_calls) group by c.id
 )
 select coalesce(jsonb_agg(jsonb_build_object('callId',c.id,'rows',m.rows,'ruleVersion','canonical-v1',
   'reviewState',coalesce(v.review,coaching_review_state(c)),
   'runId',(select id from coaching_canonical_runs where organization_id=p_org and call_id=c.id order by completed_at desc,id desc limit 1),
   'status',j.status,'jobActive',coalesce(j.status='queued' or (j.status='processing' and j.lease_expires_at>now()),false)
 ) order by requested.pos),'[]') into result
 from unnest(p_calls) with ordinality requested(id,pos)
 join calls c on c.id=requested.id and c.organization_id=p_org
 join matrix m on m.id=c.id
 left join verified v on v.call_id=c.id
 left join coaching_canonical_jobs j on j.organization_id=p_org and j.call_id=c.id;
 return result;
end $$;

create or replace function public.coaching_canonical_explorer(
 p_org uuid,p_since timestamptz,p_until timestamptz,p_rep uuid default null,
 p_search text default '',p_outcome text default null,p_calls uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare selected_calls uuid[]; total_calls integer; result jsonb;
begin
 if not coaching_session_verified() or not is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_since is null or p_until is null or not isfinite(p_since) or not isfinite(p_until) or p_until<=p_since or p_until-p_since>interval '180 days' then raise exception 'Choose a source window of up to 180 days'; end if;
 if length(coalesce(p_search,''))>200 or length(coalesce(p_outcome,''))>200 or cardinality(p_calls)>500 then raise exception 'Invalid exploration scope'; end if;
 if p_rep is not null and not coaching_can_view_rep(p_org,p_rep) then raise exception 'Representative scope is not authorized' using errcode='42501'; end if;
 if p_calls is not null and exists(select 1 from unnest(p_calls) id where not coaching_can_view_call(p_org,id)) then raise exception 'Conversation scope is not authorized' using errcode='42501'; end if;
 select coalesce(array_agg(c.id),'{}'::uuid[]) into selected_calls from calls c
 where c.organization_id=p_org and coaching_can_view_call(p_org,c.id)
 and (c.rep_id is null or coaching_can_view_rep(p_org,c.rep_id))
 and (p_rep is null or c.rep_id=p_rep) and (p_calls is null or c.id=any(p_calls))
 and (p_outcome is null or c.disposition=p_outcome)
 and coalesce(c.started_at,c.created_at)>=p_since-(p_until-p_since) and coalesce(c.started_at,c.created_at)<p_until
 and (nullif(trim(p_search),'') is null or c.id in(select id from coaching_search_calls(p_org,p_search))
  or position(lower(trim(p_search)) in lower(coalesce(c.metadata->>'recording_name','')))>0);
 select count(*) into total_calls from calls where id=any(selected_calls) and coalesce(started_at,created_at)>=p_since;
 with events as materialized (
  select e.id,e.run_id,e.rep_id,e.call_id,e.behavior_key,e.observed,e.anchor,e.opportunity,e.explanation,v.occurred call_occurred_at
  from coaching_verified_runs(p_org,selected_calls) v join coaching_canonical_observations e on e.organization_id=p_org and e.run_id=v.run_id and e.call_id=v.call_id
  where e.behavior_key<>'premature'
    and not exists(select from coaching_canonical_disputes d where d.event_id=e.id and d.status='rejected')
 ), samples as (
  select k.name,k.pos,period.current_window,
   jsonb_build_object('observed',count(*) filter(where e.observed),'eligible',count(e.id),'calls',count(distinct e.call_id),
    'rateAvailable',count(e.id)>0,'sampleAdequate',count(e.id)>=15 and count(distinct e.call_id)>=3,
    'cohortIds',coalesce(jsonb_agg(distinct e.rep_id order by e.rep_id) filter(where e.rep_id is not null),'[]'),
    'period',jsonb_build_object('start',period.lo,'end',period.hi,'label',period.label)) sample,
    count(distinct e.call_id) filter(where e.observed) observed_calls
  from unnest(array['clarification','discovery','next-step','listening']) with ordinality k(name,pos)
  cross join (values (true,p_since,p_until,'Selected source period'),
    (false,p_since-(p_until-p_since),p_since,'Previous disjoint period')) period(current_window,lo,hi,label)
  left join events e on e.behavior_key=k.name and e.call_occurred_at>=period.lo and e.call_occurred_at<period.hi
  group by k.name,k.pos,period.current_window,period.lo,period.hi,period.label
 ), active as materialized (
   select * from events where call_occurred_at>=p_since and call_occurred_at<p_until
 ), examples as (
   select distinct on(behavior_key,call_id) a.*,count(*) over(partition by behavior_key,run_id) observations
   from active a where observed order by behavior_key,call_id,anchor
 ), behavior_rows as (
  select cur.pos,jsonb_build_object('behavior',cur.name,'current',cur.sample,'previous',prev.sample,
   'comparable',(cur.sample->>'sampleAdequate')::boolean and (prev.sample->>'sampleAdequate')::boolean
       and cur.sample->'cohortIds'=prev.sample->'cohortIds',
   'observedCalls',cur.observed_calls,'recurring',(cur.sample->>'observed')::integer>=5 and cur.observed_calls>=3,
   'spread',(select coalesce(jsonb_agg(to_jsonb(s) order by s.rep_id),'[]') from (
     select e.rep_id,r.name,count(*) filter(where e.observed) observed,count(*) eligible,count(distinct e.call_id) calls
     from active e join reps r on r.id=e.rep_id and r.organization_id=p_org
     where e.behavior_key=cur.name group by e.rep_id,r.name) s),
   'outcomes',(select coalesce(jsonb_agg(to_jsonb(s) order by s.observed desc,s.outcome),'[]') from (
     select e.observed,coalesce(nullif(trim(c.disposition),''),'Unknown') outcome,count(distinct e.call_id) calls
     from active e join calls c on c.id=e.call_id and c.organization_id=p_org where e.behavior_key=cur.name
     group by e.observed,coalesce(nullif(trim(c.disposition),''),'Unknown')) s),
   'examples',(select coalesce(jsonb_agg(to_jsonb(s) order by s.occurred_at desc,s.id),'[]') from (
     select c.id,e.run_id,e.anchor,e.opportunity,e.explanation,e.observed,c.duration,c.disposition,
       coalesce(nullif(ct.company,''),nullif(trim(concat_ws(' ',ct.first_name,ct.last_name)),''),concat('Call · ',to_char(e.call_occurred_at,'Mon DD'))) title,
       e.rep_id,r.name rep_name,e.call_occurred_at occurred_at,e.observations
     from examples e join calls c on c.id=e.call_id and c.organization_id=p_org
     left join reps r on r.id=e.rep_id and r.organization_id=p_org left join contacts ct on ct.id=c.contact_id and ct.org_id=p_org
     where e.behavior_key=cur.name order by e.call_occurred_at desc,c.id limit 12) s)
  ) item
  from samples cur join samples prev on prev.name=cur.name and not prev.current_window where cur.current_window
 ), bounds as (
  select run_id,min(anchor) filter(where behavior_key='discovery') first_question,
    max(anchor) filter(where behavior_key='next-step') last_step from active where observed group by run_id
 )
 select jsonb_build_object('rows',(select jsonb_agg(item order by pos) from behavior_rows),
   'totalCalls',total_calls,'eligibleCalls',(select count(distinct call_id) from active),
   'sequenceCalls',(select count(distinct a.call_id) from active a join bounds b using(run_id)
    where a.observed and a.behavior_key='listening' and a.anchor>b.first_question and a.anchor<b.last_step),
   'ruleVersion','canonical-v1','period',jsonb_build_object('start',p_since,'end',p_until,'label','Selected source period')) into result;
 return result;
end $$;

create or replace function public.coaching_sales_evidence(p_org uuid,p_days integer,p_rep uuid,p_call uuid,p_focus uuid,p_report uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  objective jsonb; sample jsonb; period_name text; ref_ids uuid[]; ids uuid[]; old_ids uuid[]; later_ids uuid[];
  result jsonb; admin boolean; permitted uuid[]; managers uuid[]; published timestamptz; selection uuid[];
begin
 if coaching_session_verified() is not true or is_org_member(p_org,auth.uid()) is not true
   or (p_rep is not null and coaching_can_view_rep(p_org,p_rep) is not true)
   or (p_call is not null and coaching_can_view_call(p_org,p_call) is not true)
 then raise exception 'Workspace access required' using errcode='42501'; end if;
 if p_days is null or p_days not between 1 and 180 or num_nonnulls(p_call,p_focus,p_report)>1 then raise exception 'Invalid sales scope'; end if;
 admin:=is_org_admin(p_org,auth.uid());
 if p_focus is not null then
   objective:=coaching_focus_evidence(p_org,p_focus);
   if objective is null then raise exception 'Focus unavailable'; end if;
   foreach period_name in array array['baseline','followUp'] loop
     sample:=objective->period_name;
     if sample is null or sample='null'::jsonb then continue; end if;
     if objective#>>array['windows',period_name,'state'] is distinct from 'current' then raise exception 'Refresh the changed focus'; end if;
     select array_agg(distinct e.call_id) into ref_ids
       from jsonb_array_elements_text(sample->'eventIds') t(id)
       join coaching_current_canonical_observations e on e.id=t.id::uuid and e.organization_id=p_org;
     if period_name='baseline' then old_ids:=ref_ids; else later_ids:=ref_ids; end if;
   end loop;
   selection:=coalesce(old_ids,'{}')||coalesce(later_ids,'{}');
 elsif p_report is not null then
   select call_ids,completed_at into selection,published from coaching_reports
    where organization_id=p_org and id=p_report and status='completed' and coaching_sources_visible(p_org,rep_id,call_ids);
   if not found then
     select call_ids,created_at into selection,published from coaching_team_publications
      where organization_id=p_org and id=p_report and can_read_coaching_team_publication(p_report);
   end if;
   if selection is null or exists(select from unnest(selection) x where coaching_can_view_call(p_org,x) is not true)
     then raise exception 'Report sources unavailable' using errcode='42501'; end if;
 elsif p_call is not null then selection:=array[p_call]; end if;
 -- Resolve the same membership and rep permissions once per roster member.
 -- The verified session and tenant are checked above. Assigned calls still
 -- require rep visibility, and unassigned calls use the exact call ACL.
 select array_agg(r.id),array_agg(r.id) filter(where coaching_can_manage_rep(p_org,r.id))
 into permitted,managers from reps r where r.organization_id=p_org and not r.excluded_from_metrics
   and (p_rep is null or r.id=p_rep) and coaching_can_view_rep(p_org,r.id);
 select array_agg(id) into ids from (
   select c.id from calls c where c.organization_id=p_org and not c.excluded_from_metrics
   and case when c.rep_id is null then coaching_can_view_call(p_org,c.id) else c.rep_id=any(permitted) end
   and (p_rep is null or c.rep_id=p_rep)
   and ((selection is not null and c.id=any(selection)) or (selection is null
      and coalesce(c.started_at,c.created_at)>=now()-make_interval(days=>p_days) and coalesce(c.started_at,c.created_at)<=now()))
   limit 5001
 ) chosen;
 if cardinality(ids)>5000 then raise exception 'Narrow the sales period or choose a representative'; end if;
 with verified as materialized (select * from coaching_verified_runs(p_org,ids)), scoped as materialized (
  select c.id,c.rep_id,c.contact_id,c.provider call_source,c.metadata call_metadata,c.started_at,c.duration,coalesce(c.started_at,c.created_at) at_time,
   (c.excluded_from_metrics or coalesce(r.excluded_from_metrics,false)) excluded,
   exists(select 1 from call_transcripts t where t.organization_id=p_org and t.call_id=c.id
      and (nullif(trim(t.transcript_text),'') is not null or (jsonb_typeof(t.structured_turns)='array' and t.structured_turns<>'[]'::jsonb))) transcribed,
   coalesce(v.review,coaching_review_state(c)) review_state
  from calls c left join verified v on v.call_id=c.id left join reps r on r.id=c.rep_id and r.organization_id=p_org where c.organization_id=p_org and c.id=any(ids)
 ), current_events as materialized (
  select e.call_id,e.organization_id,e.behavior_key,e.stage,e.id,e.observed,v.paired from verified v join coaching_canonical_observations e on e.organization_id=p_org and e.run_id=v.run_id and e.call_id=v.call_id
  where e.behavior_key<>'premature'
    and not exists(select from coaching_canonical_disputes d where d.event_id=e.id and d.status='rejected')
 ), findings as (
  select e.call_id,e.behavior_key,
   bool_or(d.id is not null) pending,
   case when count(distinct e.stage)=1 then min(e.stage) end stage,
   count(*) filter(where observed) successes,count(*) opportunities,
   bool_and(e.paired) paired
  from current_events e
  left join coaching_canonical_disputes d on d.event_id=e.id and d.organization_id=p_org and d.status='open'
  where e.organization_id=p_org and e.call_id=any(ids) group by e.call_id,e.behavior_key
 ), evidence as (
  select call_id,jsonb_object_agg(behavior_key,jsonb_build_object('yes',successes,'n',opportunities,'pending',pending,'paired',paired,'stage',stage)) signals
  from findings group by call_id
 ), joined as (
  select c.*,e.signals,k.id link_id,k.provider,k.external_id,k.meeting_id,k.linked_at,k.scheduled_for,
    f.status,f.changed_at,f.close_day,coalesce(f.inventory_checked_at,f.recorded_at) recorded_at,f.status_at,
    m.status appointment,m.start_time meeting_time,m.end_time meeting_end,
    (l.id is not null and c.started_at is not null and k.rep_id=c.rep_id and
     (k.provider<>'gohighlevel' or (f.inventory_present is true and k.buyer_at_link=c.contact_id and
      coaching_ghl_buyer_matches(p_org,c.contact_id,c.call_source,c.call_metadata,f.inventory_location,f.provider_buyer))) and
     ((l.contact_id is null and k.provider<>'gohighlevel') or l.contact_id=c.contact_id) and not c.excluded) valid,
    exists(select 1 from coaching_canonical_observations ev join coaching_canonical_disputes d on d.event_id=ev.id
      where ev.call_id=c.id and ev.organization_id=p_org and d.organization_id=p_org
      and (d.status='open' or (d.status='rejected' and coalesce(d.resolved_at,d.created_at)>published))) flagged
  from scoped c left join evidence e on e.call_id=c.id
  left join coaching_sales_links k on k.call_id=c.id and k.organization_id=p_org and k.removed_at is null
  left join leads l on l.id=k.lead_id and l.organization_id=p_org and l.external_id=k.external_id and l.external_source=k.provider
  left join lateral (select * from coaching_sales_facts s where s.organization_id=p_org and s.lead_id=l.id
    and s.provider=k.provider and s.external_id=k.external_id and s.changed_at<=now() order by s.changed_at desc limit 1) f on true
  left join calendar_events m on m.organization_id=p_org and m.id=k.meeting_id and m.contact_id=c.contact_id
    and m.event_type in ('demo','meeting','follow_up','appointment') and m.start_time>c.started_at
 )
 select jsonb_build_object('asOf',now(),'admin',admin,'rows',coalesce(jsonb_agg(jsonb_build_object(
  'id',id,'rep',rep_id,'at',at_time,'minutes',ceil(greatest(0,duration)/60.0),'assigned',rep_id is not null,'timed',started_at is not null,
  'transcribed',transcribed,'review',review_state,'excluded',excluded,'flagged',flagged,
  'decisions',case when rep_id=any(managers) and not excluded then
   (select coalesce(jsonb_agg(jsonb_build_object('decision',x.decision,'reason',x.reason,'minutes',x.prep_minutes,'at',x.recorded_at,'event',x.event_id)),'[]')
    from coaching_review_decisions x where x.organization_id=p_org and x.call_id=joined.id and x.rep_id=joined.rep_id and (p_focus is null or x.objective_id=p_focus)
    and exists(select 1 from current_events ev where ev.id=x.event_id and ev.call_id=x.call_id)
    and not exists(select 1 from coaching_canonical_disputes d where d.event_id=x.event_id and d.status='open')) else '[]'::jsonb end,
  'signals',coalesce(signals,'{}'),'period',case when id=any(old_ids) then 'baseline' when id=any(later_ids) then 'followUp' end,
  'rescheduled',coalesce(valid and meeting_time<>scheduled_for,false),
  'choices',case when admin and p_call is not null and not excluded and contact_id is not null and started_at is not null then
    jsonb_build_object('opportunities',coalesce((select jsonb_agg(jsonb_build_object('provider',item.external_source,'external',item.external_id) order by item.external_source,item.external_id)
      from (select l.external_source,l.external_id from leads l where l.organization_id=p_org and l.contact_id=joined.contact_id
        and (select l.external_source<>'gohighlevel' or (f.inventory_present and
          coaching_ghl_buyer_matches(p_org,joined.contact_id,joined.call_source,joined.call_metadata,f.inventory_location,f.provider_buyer))
          from coaching_sales_facts f
          where f.organization_id=p_org and f.lead_id=l.id and f.external_id=l.external_id and f.provider=l.external_source
          order by f.changed_at desc limit 1)
        and not exists(select 1 from coaching_sales_links k where k.organization_id=p_org and k.provider=l.external_source and k.external_id=l.external_id and k.removed_at is null and k.call_id<>joined.id)
        order by l.external_source,l.external_id limit 20) item),'[]'::jsonb),
      'meetings',coalesce((select jsonb_agg(jsonb_build_object('id',item.id,'start',item.start_time,'type',item.event_type) order by item.start_time,item.id)
       from (select m.id,m.start_time,m.event_type from calendar_events m where m.organization_id=p_org and m.contact_id=joined.contact_id
        and m.event_type in ('demo','meeting','follow_up','appointment') and m.start_time>joined.started_at
        and not exists(select 1 from coaching_sales_links k where k.organization_id=p_org and k.meeting_id=m.id and k.removed_at is null and k.call_id<>joined.id)
        order by m.start_time,m.id limit 20) item),'[]'::jsonb)) end,
  'link',case when admin and p_call is not null then link_id end,
  'external',case when admin and p_call is not null then external_id end,
  'meetingId',case when admin and p_call is not null then meeting_id end,
  'provider',case when valid then provider end,'updated',case when valid then changed_at end,
  'synced',case when valid then recorded_at end,'closeDay',case when valid then close_day end,
  'sale',case when not valid or valid is null then case when link_id is null then 'unlinked' else 'check' end
     when changed_at is null or status='unknown' then 'unknown'
     when close_day is not null and (close_day<(started_at at time zone 'UTC')::date or close_day>(now() at time zone 'UTC')::date) then 'check'
     when status in ('won','lost','abandoned') and (changed_at<started_at or status_at<started_at) then 'check'
     else status end,
  'meeting',case when valid is not true then 'unlinked'
    when meeting_time<=started_at+interval '14 days' and appointment='completed' and meeting_end<=now() then 'held'
    when meeting_time<=started_at+interval '14 days' and appointment='no_show' and meeting_time<=now() then 'no_show'
    when meeting_time<=started_at+interval '14 days' and appointment='cancelled' then 'cancelled'
    when meeting_time>started_at+interval '14 days' then 'outside'
    when started_at+interval '14 days'>now() then 'pending' else 'unknown' end
 ) order by at_time desc,id),'[]'::jsonb)) into result from joined;
 return result;
end $$;
notify pgrst,'reload schema';
