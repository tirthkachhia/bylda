-- Full-cohort presentation metrics. Counts never depend on the loaded source page.
create function public.coaching_canonical_explorer(
 p_org uuid,p_since timestamptz,p_until timestamptz,p_rep uuid default null,
 p_search text default '',p_outcome text default null,p_calls uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare selected_calls uuid[]; key text; current_sample jsonb; previous_sample jsonb;
 spread jsonb; outcomes jsonb; examples jsonb; rows jsonb='[]'; comparable boolean;
 observed_calls integer; total_calls integer; eligible_calls integer; sequence_calls integer;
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
 select count(distinct call_id) into eligible_calls from coaching_current_canonical_observations
 where organization_id=p_org and call_id=any(selected_calls) and call_occurred_at>=p_since and call_occurred_at<p_until;
 foreach key in array array['clarification','premature','discovery','next-step','listening'] loop
  select jsonb_build_object('observed',count(*) filter(where observed),'eligible',count(*),'calls',count(distinct call_id),
   'rateAvailable',count(*)>0,'sampleAdequate',count(*)>=5 and count(distinct call_id)>=3,
   'cohortIds',coalesce(jsonb_agg(distinct rep_id) filter(where rep_id is not null),'[]'),
   'period',jsonb_build_object('start',p_since,'end',p_until,'label','Selected source period')),
   count(distinct call_id) filter(where observed)
  into current_sample,observed_calls from coaching_current_canonical_observations
  where organization_id=p_org and call_id=any(selected_calls) and behavior_key=key and call_occurred_at>=p_since and call_occurred_at<p_until;
  select jsonb_build_object('observed',count(*) filter(where observed),'eligible',count(*),'calls',count(distinct call_id),
   'rateAvailable',count(*)>0,'sampleAdequate',count(*)>=5 and count(distinct call_id)>=3,
   'cohortIds',coalesce(jsonb_agg(distinct rep_id) filter(where rep_id is not null),'[]'),
   'period',jsonb_build_object('start',p_since-(p_until-p_since),'end',p_since,'label','Previous disjoint period'))
  into previous_sample from coaching_current_canonical_observations
  where organization_id=p_org and call_id=any(selected_calls) and behavior_key=key and call_occurred_at>=p_since-(p_until-p_since) and call_occurred_at<p_since;
  comparable=(current_sample->>'sampleAdequate')::boolean and (previous_sample->>'sampleAdequate')::boolean
   and current_sample->'cohortIds'=previous_sample->'cohortIds';
  select coalesce(jsonb_agg(to_jsonb(s) order by s.rep_id),'[]') into spread from (
   select e.rep_id,r.name,count(*) filter(where e.observed) observed,count(*) eligible,count(distinct e.call_id) calls
   from coaching_current_canonical_observations e join reps r on r.id=e.rep_id and r.organization_id=p_org
   where e.organization_id=p_org and e.call_id=any(selected_calls) and e.behavior_key=key and e.call_occurred_at>=p_since and e.call_occurred_at<p_until
   group by e.rep_id,r.name) s;
  -- One call per outcome group. Missing outcomes stay explicit, not negative.
  select coalesce(jsonb_agg(to_jsonb(s) order by s.observed desc,s.outcome),'[]') into outcomes from (
   select e.observed,coalesce(nullif(trim(c.disposition),''),'Unknown') outcome,count(distinct e.call_id) calls
   from coaching_current_canonical_observations e join calls c on c.id=e.call_id and c.organization_id=p_org
   where e.organization_id=p_org and e.call_id=any(selected_calls) and e.behavior_key=key and e.call_occurred_at>=p_since and e.call_occurred_at<p_until
   group by e.observed,coalesce(nullif(trim(c.disposition),''),'Unknown')) s;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.occurred_at desc,s.id),'[]') into examples from (
   select c.id,e.run_id,e.anchor,e.opportunity,e.explanation,e.observed,c.duration,c.disposition,
    coalesce(nullif(ct.company,''),nullif(trim(concat_ws(' ',ct.first_name,ct.last_name)),''),nullif(c.metadata->>'recording_name',''),nullif(c.metadata->>'original_filename',''),concat('Conversation · ',to_char(e.call_occurred_at,'Mon DD'))) title,
    e.rep_id,r.name rep_name,e.call_occurred_at occurred_at,
    (select count(*) from coaching_current_canonical_observations x where x.run_id=e.run_id and x.behavior_key=key and x.observed) observations
   from (select distinct on(call_id) * from coaching_current_canonical_observations where organization_id=p_org and call_id=any(selected_calls)
    and behavior_key=key and call_occurred_at>=p_since and call_occurred_at<p_until and observed order by call_id,anchor) e
   join calls c on c.id=e.call_id and c.organization_id=p_org left join reps r on r.id=e.rep_id and r.organization_id=p_org
   left join contacts ct on ct.id=c.contact_id and ct.org_id=p_org
   order by e.call_occurred_at desc,c.id limit 12) s;
  rows=rows||jsonb_build_array(jsonb_build_object('behavior',key,'current',current_sample,'previous',previous_sample,'comparable',comparable,
   'observedCalls',observed_calls,'recurring',(current_sample->>'observed')::integer>=5 and observed_calls>=3,
   'spread',spread,'outcomes',outcomes,'examples',examples));
 end loop;
 select count(distinct a.call_id) into sequence_calls from coaching_current_canonical_observations a
 where a.organization_id=p_org and a.call_id=any(selected_calls) and a.call_occurred_at>=p_since and a.call_occurred_at<p_until
 and a.behavior_key='discovery' and a.observed and exists(select 1 from coaching_current_canonical_observations b
  where b.run_id=a.run_id and b.behavior_key='listening' and b.observed and b.anchor>a.anchor and exists(
   select 1 from coaching_current_canonical_observations c where c.run_id=b.run_id and c.behavior_key='next-step' and c.observed and c.anchor>b.anchor));
 return jsonb_build_object('rows',rows,'totalCalls',total_calls,'eligibleCalls',eligible_calls,'sequenceCalls',sequence_calls,
  'ruleVersion','canonical-v1','period',jsonb_build_object('start',p_since,'end',p_until,'label','Selected source period'));
end $$;
revoke all on function public.coaching_canonical_explorer(uuid,timestamptz,timestamptz,uuid,text,text,uuid[]) from public,anon;
grant execute on function public.coaching_canonical_explorer(uuid,timestamptz,timestamptz,uuid,text,text,uuid[]) to authenticated;

create function public.read_coaching_canonical_sources(p_org uuid,p_calls uuid[] default null,p_since timestamptz default null,p_until timestamptz default null,p_rep uuid default null,p_offset integer default 0,p_behavior text default null,p_search text default '',p_outcome text default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not coaching_session_verified() or not is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_offset is null or p_offset<0 or p_offset>100000 or cardinality(p_calls)>100 or length(coalesce(p_search,''))>200 or length(coalesce(p_outcome,''))>200 then raise exception 'Invalid source page'; end if;
 if p_behavior is not null and p_behavior not in ('discovery','clarification','listening','premature','next-step') then raise exception 'Unknown canonical behavior'; end if;
 if (p_since is null)<>(p_until is null) or (p_since is not null and (not isfinite(p_since) or not isfinite(p_until) or p_until<=p_since or p_until-p_since>interval '180 days')) then raise exception 'Choose a source window of up to 180 days'; end if;
 if p_rep is not null and not coaching_can_view_rep(p_org,p_rep) then raise exception 'Representative scope is not authorized' using errcode='42501'; end if;
 if p_calls is not null and exists(select 1 from unnest(p_calls) id where not coaching_can_view_call(p_org,id)) then raise exception 'Conversation scope is not authorized' using errcode='42501'; end if;
 with authorized as(select e.* from coaching_current_canonical_observations e join calls c on c.id=e.call_id and c.organization_id=p_org
  where e.organization_id=p_org and (p_calls is null or e.call_id=any(p_calls)) and (p_rep is null or e.rep_id=p_rep)
  and (p_behavior is null or e.behavior_key=p_behavior) and (p_since is null or (e.call_occurred_at>=p_since and e.call_occurred_at<p_until))
  and coaching_can_view_call(p_org,e.call_id) and (e.rep_id is null or coaching_can_view_rep(p_org,e.rep_id))
  and (p_outcome is null or c.disposition=p_outcome)
  and (nullif(trim(p_search),'') is null or c.id in(select id from coaching_search_calls(p_org,p_search)) or position(lower(trim(p_search)) in lower(coalesce(c.metadata->>'recording_name','')))>0)),
 page as(select * from authorized order by call_occurred_at desc,id offset p_offset limit 100)
 select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(page) order by call_occurred_at desc,id) from page),'[]'),
  'total',(select count(*) from authorized),'nextOffset',case when (select count(*) from authorized)>p_offset+100 then p_offset+100 else null end) into result;
 return result;
end $$;
revoke all on function public.read_coaching_canonical_sources(uuid,uuid[],timestamptz,timestamptz,uuid,integer,text,text,text) from public,anon;
grant execute on function public.read_coaching_canonical_sources(uuid,uuid[],timestamptz,timestamptz,uuid,integer,text,text,text) to authenticated;
