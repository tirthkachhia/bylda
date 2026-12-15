-- Preserve original recordings, reports and immutable rule snapshots. Hiding a rep
-- also hides future calls and derived rows via the existing restrictive RLS policies.
alter table public.reps add column excluded_from_metrics boolean not null default false;
alter table public.calls add column excluded_from_metrics boolean not null default false;
create function public.protect_metric_exclusion() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if current_user in ('anon','authenticated') and
   (case when tg_op='INSERT' then new.excluded_from_metrics else new.excluded_from_metrics is distinct from old.excluded_from_metrics end)
 then raise exception 'Metric exclusions require administration' using errcode='42501'; end if;
 return new;
end $$;
create trigger protect_metric_exclusion before insert or update on public.reps for each row execute function public.protect_metric_exclusion();
create trigger protect_metric_exclusion before insert or update on public.calls for each row execute function public.protect_metric_exclusion();

create or replace function public.coaching_can_view_rep(org uuid, rep uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select public.is_org_member(org,auth.uid()) and exists(select 1 from reps where id=rep and organization_id=org and not excluded_from_metrics) and (
   public.coaching_can_manage_rep(org,rep) or exists(
     select 1 from public.reps r where r.id=rep and r.organization_id=org and r.user_id=auth.uid()
   )
 )
$$;
create or replace function public.coaching_can_view_call(org uuid,target uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select public.coaching_session_verified() and public.is_org_member(org,auth.uid()) and exists(
   select 1 from public.calls c where c.id=target and c.organization_id=org and not c.excluded_from_metrics
     and not exists(select 1 from reps r where r.id=c.rep_id and r.excluded_from_metrics) and (
     public.is_org_admin(org,auth.uid()) or public.coaching_can_view_rep(org,c.rep_id)
     or (c.rep_id is null and c.user_id=auth.uid())
   )
 )
$$;

-- Keep one positive rule. Historical early-answer judgments have different
-- eligibility and cannot be inverted or added to the clarification denominator.
create or replace view public.coaching_current_canonical_observations as
with latest as(select distinct on(r.call_id) r.* from coaching_canonical_runs r join calls c on c.id=r.call_id and c.organization_id=r.organization_id
 join lateral(select * from call_transcripts where call_id=c.id and organization_id=c.organization_id order by created_at desc,id desc limit 1) t on t.id=r.transcript_id
 where not c.excluded_from_metrics and not exists(select 1 from reps p where p.id=c.rep_id and p.excluded_from_metrics) and r.rule_version='canonical-v1' and r.coverage->>'complete'='true' and r.rep_id is not distinct from c.rep_id
 and t.transcript_text=r.source_snapshot->>'transcript_text' and coalesce(t.structured_turns,'null'::jsonb)=coalesce(r.source_snapshot->'structured_turns','null'::jsonb)
 order by r.call_id,r.completed_at desc,r.id desc)
select e.*,r.call_occurred_at,r.rule_version from coaching_canonical_observations e join latest r on r.id=e.run_id
where e.behavior_key<>'premature' and not exists(select 1 from coaching_canonical_disputes d where d.event_id=e.id and d.status='rejected');

create or replace function public.install_canonical_definitions(p_org uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare rule record; v integer;
begin
 perform 1 from organizations where id=p_org for update;
 for rule in select * from (values
  ('discovery','Asks about needs','Eligible: exploration of a buyer need, goal, constraint or current process before a recommendation. Observed: a relevant representative question elicits or clarifies it. Pitches, assumed needs and service-only exchanges do not count.'),
  ('clarification','Clarifies before answering','Eligible: an identifiable buyer concern with an observable representative response, not already clarified in supplied context. Observed: a question or interpretation check identifies the underlying concern before a substantive answer or pitch.'),
  ('listening','Checks understanding','Eligible: a meaningful buyer need, concern or preference followed by a representative response. Observed: a specific reflection or acknowledgment plus an understanding check or relevant follow-up. Generic okay, silence and inferred attention do not count.'),
  ('next-step','Confirms next step','Eligible: a future action is proposed or negotiated and both parties relevant turns are available. Observed: the representative confirms a specific action and the buyer explicitly accepts it. Truncated endings, unanswered proposals and unrelated acknowledgments do not establish an occurrence or non-occurrence.')
 ) as rules(key,label,definition) loop
  if not exists(select 1 from coaching_behavior_definitions where organization_id=p_org and behavior_key=rule.key and source_version='canonical-v1') then
   select coalesce(max(version),0)+1 into v from coaching_behavior_definitions where organization_id=p_org and behavior_key=rule.key;
   insert into coaching_behavior_definitions(organization_id,behavior_key,version,label,definition,source_family,source_stages,minimum_events,minimum_calls,approved_by,origin,source_version)
   values(p_org,rule.key,v,rule.label,rule.definition,'canonical','{}',5,3,null,'product_default','canonical-v1');
  end if;
 end loop;
end $$;

create or replace function public.measure_coaching_behavior(p_definition uuid,p_reps uuid[],p_start timestamptz,p_end timestamptz)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare d public.coaching_behavior_definitions; sample jsonb;
begin
 select * into d from coaching_behavior_definitions where id=p_definition;
 if d.source_family<>'canonical' then return public.measure_coaching_family_behavior(p_definition,p_reps,p_start,p_end); end if;
 select jsonb_build_object('observed',count(*) filter(where observed),'eligible',count(*),'calls',count(distinct call_id),
  'eventIds',coalesce(jsonb_agg(id order by call_occurred_at,id),'[]'), 'cohortIds',coalesce(jsonb_agg(distinct rep_id),'[]'),
  'contextKeys',coalesce(jsonb_agg(distinct rule_version),'[]'), 'rateAvailable',count(*)>0,
  'sampleAdequate',count(*)>=greatest(15,d.minimum_events) and count(distinct call_id)>=greatest(3,d.minimum_calls),
  'definitionId',d.id,'definitionVersion',d.version,'period',jsonb_build_object('start',p_start,'end',p_end,'label','Selected source period'),
  'limitation','Frequency among independently verified detected opportunities. Small samples are shown with counts, not scores; at least 15 opportunities across 3 calls are required for pattern and period-change claims.') into sample
 from coaching_current_canonical_observations e where organization_id=d.organization_id and rep_id=any(p_reps) and behavior_key=d.behavior_key and rule_version=d.source_version
 and call_occurred_at>=p_start and call_occurred_at<p_end and (cardinality(d.source_stages)=0 or stage=any(d.source_stages));
 return sample;
end $$;

create or replace function public.coaching_behavior_landscape(p_org uuid,p_since timestamptz,p_until timestamptz,p_rep uuid default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare selected_reps uuid[]; d public.coaching_behavior_definitions; current_sample jsonb; previous_sample jsonb; result jsonb='[]'; comparable boolean;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_since is null or p_until is null or not isfinite(p_since) or not isfinite(p_until) or p_until<=p_since or p_until-p_since>interval '180 days' then raise exception 'Choose a reporting window of up to 180 days'; end if;
 if p_rep is not null and not public.coaching_can_view_rep(p_org,p_rep) then raise exception 'Representative scope is not authorized' using errcode='42501'; end if;
 select coalesce(array_agg(id order by id),'{}'::uuid[]) into selected_reps from reps where organization_id=p_org and (p_rep is null or id=p_rep) and public.coaching_can_view_rep(p_org,id);
 for d in select distinct on(behavior_key) * from coaching_behavior_definitions where organization_id=p_org and behavior_key<>'premature' order by behavior_key,version desc loop
  current_sample=measure_coaching_behavior(d.id,selected_reps,p_since,p_until);
  previous_sample=measure_coaching_behavior(d.id,selected_reps,p_since-(p_until-p_since),p_since);
  comparable=coalesce((current_sample->>'sampleAdequate')::boolean,false) and (current_sample->>'eligible')::int>=15 and (current_sample->>'calls')::int>=3 and coalesce((previous_sample->>'sampleAdequate')::boolean,false) and (previous_sample->>'eligible')::int>=15 and (previous_sample->>'calls')::int>=3
   and current_sample->'contextKeys'=previous_sample->'contextKeys' and current_sample->'cohortIds'=previous_sample->'cohortIds';
  result=result||jsonb_build_array(jsonb_build_object('behavior',d.behavior_key,'label',d.label,'definitionId',d.id,'definitionVersion',d.version,'origin',d.origin,'sourceVersion',d.source_version,'current',current_sample,'previous',previous_sample,'comparable',comparable,
   'limitation','Verified detected opportunities, not exhaustive exposure. Small samples are descriptive. Periods are disjoint; call mix and cohort changes can confound differences.'));
 end loop;
 return result;
end $$;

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
   'runId',(select id from coaching_canonical_runs where organization_id=p_org and call_id=call order by completed_at desc,id desc limit 1),
   'status',(select status from coaching_canonical_jobs where organization_id=p_org and call_id=call)));
 end loop;
 return result;
end $$;

create or replace function public.coaching_canonical_explorer(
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
 foreach key in array array['clarification','discovery','next-step','listening'] loop
  select jsonb_build_object('observed',count(*) filter(where observed),'eligible',count(*),'calls',count(distinct call_id),
   'rateAvailable',count(*)>0,'sampleAdequate',count(*)>=15 and count(distinct call_id)>=3,
   'cohortIds',coalesce(jsonb_agg(distinct rep_id) filter(where rep_id is not null),'[]'),
   'period',jsonb_build_object('start',p_since,'end',p_until,'label','Selected source period')),
   count(distinct call_id) filter(where observed)
  into current_sample,observed_calls from coaching_current_canonical_observations
  where organization_id=p_org and call_id=any(selected_calls) and behavior_key=key and call_occurred_at>=p_since and call_occurred_at<p_until;
  select jsonb_build_object('observed',count(*) filter(where observed),'eligible',count(*),'calls',count(distinct call_id),
   'rateAvailable',count(*)>0,'sampleAdequate',count(*)>=15 and count(distinct call_id)>=3,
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
    coalesce(nullif(ct.company,''),nullif(trim(concat_ws(' ',ct.first_name,ct.last_name)),''),concat('Call · ',to_char(e.call_occurred_at,'Mon DD'))) title,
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

-- Feedback is personal and points at a real, authorized finding.
create table public.coaching_finding_votes (
 event_id uuid references public.coaching_canonical_observations(id) on delete cascade,
 user_id uuid default auth.uid() references auth.users(id) on delete cascade,
 useful boolean not null, primary key (event_id,user_id)
);
alter table public.coaching_finding_votes enable row level security;
create policy own_visible_vote on public.coaching_finding_votes for all to authenticated
 using(user_id=auth.uid() and exists(select 1 from public.coaching_canonical_observations e where e.id=event_id))
 with check(user_id=auth.uid() and exists(select 1 from public.coaching_canonical_observations e where e.id=event_id));
grant select,insert,update on public.coaching_finding_votes to authenticated;

-- Rank the entire authorized period before pagination, so the first call isn't
-- just the first miss in the most recent page.
create function public.coaching_review_calls(p_org uuid,p_since timestamptz,p_until timestamptz,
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
 left join lateral (
  select r.coverage->>'complete'='true' and coalesce((r.coverage->>'withheld')::int,0)=0 as reviewed
  from coaching_canonical_runs r join lateral (select * from call_transcripts t where t.call_id=c.id and t.organization_id=p_org order by created_at desc,id desc limit 1) t on t.id=r.transcript_id
  where r.call_id=c.id and r.organization_id=p_org and r.rep_id is not distinct from c.rep_id
  and r.source_snapshot->>'transcript_text'=t.transcript_text and coalesce(t.structured_turns,'null'::jsonb)=coalesce(r.source_snapshot->'structured_turns','null'::jsonb)
  order by r.completed_at desc,r.id desc limit 1
 ) review on p_result in ('No chance','Not enough evidence')
 where case p_result when 'Missed' then f.missed when 'Done' then f.done
  when 'No chance' then f.call_id is null and review.reviewed
  when 'Not enough evidence' then f.call_id is null and not coalesce(review.reviewed,false)
  when 'Processing' then c.metadata->>'coaching_stage' in ('queued','transcribing','transcribed','scoring','analyzing')
  when 'Failed' then c.metadata->>'coaching_stage' in ('failed','analysis_failed')
  else p_behavior is null or f.call_id is not null end
 order by case when p_order='Worth reviewing' then case when f.missed then 0 when f.done then 1 else 2 end end,
 case when p_order='Oldest' then coalesce(c.started_at,c.created_at) end,
 coalesce(c.started_at,c.created_at) desc,c.id
$$;
revoke all on function public.coaching_review_calls(uuid,timestamptz,timestamptz,uuid,text,text,text,text,text) from public,anon;
grant execute on function public.coaching_review_calls(uuid,timestamptz,timestamptz,uuid,text,text,text,text,text) to authenticated;

-- Serialize overlapping assignments by rep, including multi-rep focus areas.
create function public.check_active_focus() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.status not in ('draft','completed') then
  perform 1 from reps where organization_id=new.organization_id and id=any(new.participant_ids) order by id for update;
  if exists(select 1 from coaching_objectives where organization_id=new.organization_id and id<>new.id and participant_ids && new.participant_ids and status not in ('draft','completed')) then
   raise exception 'Finish the current focus before assigning another one.';
  end if;
 end if;
 if new.status='completed' and new.result->>'conclusion'='descriptive_comparison'
   and (coalesce((new.baseline->>'sampleAdequate')::boolean,false) is false
    or coalesce((new.result->'followUp'->>'sampleAdequate')::boolean,false) is false
    or (new.baseline->>'eligible')::int<15 or (new.result->'followUp'->>'eligible')::int<15) then
   new.result=jsonb_set(new.result,'{conclusion}','"no_conclusion"');
 end if;
 return new;
end $$;
create trigger check_active_focus before insert or update of status on public.coaching_objectives for each row execute function public.check_active_focus();
