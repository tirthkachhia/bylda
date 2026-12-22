-- Explicit, manager-recorded results only. A transcript commitment is a separate signal.
alter table public.coaching_recorded_outcomes drop constraint coaching_recorded_outcomes_outcome_check;
alter table public.coaching_recorded_outcomes add constraint coaching_recorded_outcomes_outcome_check
 check(outcome in ('application_completed','approved','placed','declined','cancelled','unknown',
                   'next_step_booked','next_step_not_booked'));
create index recorded_bookings on public.coaching_recorded_outcomes(organization_id,call_id,occurred_at desc)
 where outcome in ('next_step_booked','next_step_not_booked');

-- Being able to see one's own calls does not confer management rights.
create or replace function public.import_coaching_outcomes(p_org uuid,p_rows jsonb)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare inserted integer;
begin
 if not coaching_session_verified() or not coaching_is_manager(p_org) then
  raise exception 'Verified manager required' using errcode='42501';
 end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
  raise exception 'Provide 1-500 outcome rows';
 end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where r->>'outcome' in ('next_step_booked','next_step_not_booked') and
    (coalesce(r->>'occurred_at','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
     or (r->>'occurred_at')::timestamptz>clock_timestamp())) then
  raise exception 'Booking results require an actual timestamp with a time zone';
 end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where not exists(
   select 1 from calls c where c.id=(r->>'call_id')::uuid and c.organization_id=p_org
    and coaching_can_view_call(p_org,c.id) and coaching_can_manage_rep(p_org,c.rep_id))) then
  raise exception 'One or more calls are outside your team' using errcode='42501';
 end if;
 insert into coaching_recorded_outcomes(organization_id,call_id,outcome,occurred_at,source_reference,recorded_by)
 select p_org,(r->>'call_id')::uuid,r->>'outcome',(r->>'occurred_at')::timestamptz,
  coalesce(r->>'source_reference',''),auth.uid() from jsonb_array_elements(p_rows) r on conflict do nothing;
 get diagnostics inserted=row_count;
 return inserted;
end $$;

-- Earlier snapshots did not retain segment sources. New runs bind the
-- timing input and audio quality at both publication and read time.
create function public.coaching_timing_source_matches(t public.call_transcripts,snapshot jsonb)
returns boolean language sql immutable set search_path=public,pg_temp as $$
 select not (snapshot ? 'objection_version') or (
  coalesce(t.structured_meta,'null'::jsonb) is not distinct from snapshot->'structured_meta'
  and (case when jsonb_typeof(t.structured_turns)='array' and t.structured_turns<>'[]' then true
       else coalesce(t.speaker_segments,'null'::jsonb) is not distinct from snapshot->'speaker_segments' end))
$$;
revoke all on function public.coaching_timing_source_matches(public.call_transcripts,jsonb) from public,anon,authenticated;
grant execute on function public.coaching_timing_source_matches(public.call_transcripts,jsonb) to service_role;

-- Retain the derived window atomically alongside the exact verified claim.
-- Preserve the lease, chunk coverage and source checks of canonical-v1.
create or replace function public.complete_coaching_canonical_chunk(p_job uuid,p_token uuid,p_chunk integer,p_result jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare j public.coaching_canonical_jobs; c public.calls; t public.call_transcripts; combined jsonb; chunk jsonb; observation jsonb; run uuid; turn_count integer; withheld integer;
begin
 select * into j from coaching_canonical_jobs where id=p_job for update;
 if j.status is distinct from 'processing' or j.lease_token is distinct from p_token or j.lease_expires_at<=now() then raise exception 'Canonical analysis lease is no longer current' using errcode='40001'; end if;
 select * into c from calls where id=j.call_id for update;
 select * into t from call_transcripts where call_id=c.id and organization_id=c.organization_id order by created_at desc,id desc limit 1 for update;
 if t.id is distinct from j.transcript_id or t.transcript_text is distinct from j.source_snapshot->>'transcript_text' or c.rep_id is distinct from j.rep_id
  or not coaching_timing_source_matches(t,j.source_snapshot)
  or coalesce(t.structured_turns,'null'::jsonb) is distinct from coalesce(j.source_snapshot->'structured_turns','null'::jsonb) then
  update coaching_canonical_jobs set status='failed',lease_token=null,lease_expires_at=null,error_message='Transcript or representative changed; retry using the current source.',updated_at=now() where id=j.id;
  return jsonb_build_object('state','superseded');
 end if;
 if p_chunk is distinct from jsonb_array_length(j.results) or p_result->>'version' is distinct from 'canonical-v1' or p_result->>'complete' is distinct from 'true'
  or jsonb_typeof(p_result->'observations') is distinct from 'array' or jsonb_typeof(p_result->'covered_turn_ids') is distinct from 'array' then raise exception 'Incomplete canonical source chunk'; end if;
 combined=j.results||jsonb_build_array(p_result);
 if jsonb_array_length(combined)<j.chunks then
  update coaching_canonical_jobs set results=combined,status='queued',lease_token=null,lease_expires_at=null,updated_at=now() where id=j.id;
  return jsonb_build_object('state','processing','nextChunk',jsonb_array_length(combined),'chunks',j.chunks);
 end if;
 select sum(jsonb_array_length(value->'covered_turn_ids')),sum(coalesce((value->>'withheld')::integer,0)) into turn_count,withheld from jsonb_array_elements(combined);
 insert into coaching_canonical_runs(organization_id,call_id,rep_id,transcript_id,rule_version,call_occurred_at,started_at,source_snapshot,coverage,models)
 values(j.organization_id,j.call_id,j.rep_id,j.transcript_id,'canonical-v1',coalesce(c.started_at,c.created_at),j.started_at,j.source_snapshot,
  jsonb_build_object('complete',true,'chunks',j.chunks,'analyzed_turns',turn_count,'withheld',withheld,'denominator','independently verified detected opportunities, not exhaustive exposure'),
  (select coalesce(jsonb_agg(distinct model),'[]') from jsonb_array_elements(combined) part cross join lateral jsonb_array_elements_text(part->'models') model)) returning id into run;
 for chunk in select value from jsonb_array_elements(combined) loop
  for observation in select value from jsonb_array_elements(chunk->'observations') loop
   insert into coaching_canonical_observations(organization_id,run_id,call_id,rep_id,behavior_key,anchor,observed,stage,opportunity,explanation,confidence,evidence)
   values(j.organization_id,run,j.call_id,j.rep_id,observation->>'key',(observation->>'anchor')::integer,(observation->>'observed')::boolean,observation->>'stage',observation->>'opportunity',observation->>'explanation',observation->>'confidence',
    jsonb_build_object('context',observation->'context','rep',observation->'rep','buyer',observation->'buyer')
    || case when observation->>'key'='clarification' and observation ? 'objection'
       then jsonb_build_object('objection',observation->'objection') else '{}'::jsonb end);
  end loop;
 end loop;
 update coaching_canonical_jobs set results=combined,status='completed',run_id=run,lease_token=null,lease_expires_at=null,error_message=null,updated_at=now() where id=j.id;
 return jsonb_build_object('state','completed','runId',run);
end $$;

create trigger canonical_timing_source_changed after update of speaker_segments,structured_meta on public.call_transcripts
 for each row when (old.structured_meta is distinct from new.structured_meta or
   ((jsonb_typeof(new.structured_turns) is distinct from 'array' or new.structured_turns='[]') and old.speaker_segments is distinct from new.speaker_segments))
 execute function public.invalidate_coaching_canonical_source();

-- Reuse the current-run filter, including transcript, rep, exclusion and rejection checks.
-- Also guard segment-only transcripts and quality changes for the new timing evidence.
create or replace view public.coaching_current_canonical_observations as
with latest as (
 select distinct on(r.call_id) r.* from coaching_canonical_runs r
 join calls c on c.id=r.call_id and c.organization_id=r.organization_id
 join lateral(select * from call_transcripts where call_id=c.id and organization_id=c.organization_id
  order by created_at desc,id desc limit 1) t on t.id=r.transcript_id
 where not c.excluded_from_metrics and not exists(select 1 from reps p where p.id=c.rep_id and p.excluded_from_metrics)
 and r.rule_version='canonical-v1' and r.coverage->>'complete'='true' and r.rep_id is not distinct from c.rep_id
 and t.transcript_text=r.source_snapshot->>'transcript_text'
 and coalesce(t.structured_turns,'null'::jsonb)=coalesce(r.source_snapshot->'structured_turns','null'::jsonb)
 order by r.call_id,r.completed_at desc,r.id desc)
select e.*,r.call_occurred_at,r.rule_version from coaching_canonical_observations e
 join latest r on r.id=e.run_id and r.call_id=e.call_id and r.organization_id=e.organization_id
   and e.rep_id is not distinct from r.rep_id
 join call_transcripts t on t.id=r.transcript_id
where e.behavior_key<>'premature'
 and coaching_timing_source_matches(t,r.source_snapshot)
 and not exists(select 1 from coaching_canonical_disputes d where d.event_id=e.id and d.status='rejected');
revoke all on public.coaching_current_canonical_observations from public,anon,authenticated;

create or replace function public.coaching_review_state(c public.calls) returns text
language sql stable set search_path=public,pg_temp as $$
 select coalesce((
  select case when not coaching_timing_source_matches(t,r.source_snapshot) then null
   when coalesce((r.coverage->>'withheld')::int,0)=0 then 'complete' else 'partial' end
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

-- One row per call before joining bookings. No implicit negatives for partial
-- calls, uncited replies, overlapping claims, or unresolved handoffs.
create function public.coaching_objection_report(p_org uuid,p_since timestamptz,p_until timestamptz,p_rep uuid default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare report jsonb;
begin
 if not coaching_session_verified() or not is_org_member(p_org,auth.uid()) then
  raise exception 'Verified workspace access required' using errcode='42501';
 end if;
 if p_since is null or p_until is null or not isfinite(p_since) or not isfinite(p_until)
    or p_until<=p_since or p_until-p_since>interval '180 days' then raise exception 'Invalid reporting window'; end if;
 if p_rep is not null and not coaching_can_view_rep(p_org,p_rep) then
  raise exception 'Representative scope is not authorized' using errcode='42501';
 end if;
 with eligible as materialized (
  select e.id,e.anchor,e.run_id,e.call_id,e.rep_id,e.observed,c.started_at,
   e.evidence->'objection' w,
   coalesce((r.coverage->>'withheld')::int,1)=0 and not exists(
    select 1 from coaching_canonical_observations x join coaching_canonical_disputes d on d.event_id=x.id
    where x.run_id=e.run_id and x.behavior_key='clarification' and d.status<>'upheld'
   ) as complete,
   count(*) over(partition by e.run_id,e.evidence->'objection'->>'responseTurn') as shared
  from coaching_current_canonical_observations e
  join calls c on c.id=e.call_id and c.organization_id=p_org
  join coaching_canonical_runs r on r.id=e.run_id
  where e.organization_id=p_org and e.behavior_key='clarification' and (p_rep is null or e.rep_id=p_rep)
   and coaching_can_view_rep(p_org,e.rep_id) and coaching_can_view_call(p_org,e.call_id)
   and c.started_at=e.call_occurred_at and c.started_at<=now() and c.started_at>=p_since and c.started_at<p_until
   and not exists(select 1 from coaching_canonical_disputes d where d.event_id=e.id and d.status<>'upheld')
 ), events as materialized (
  select *,coalesce(w->>'topic','unknown') topic,
   case when shared=1 then (w->>'interrupted')::boolean end interrupted,
   case when shared=1 then (w->>'pauseSeconds')::numeric end pause,
   case when shared=1 then (w->>'repSeconds')::numeric end rep_s,
   case when shared=1 then (w->>'buyerSeconds')::numeric end buyer_s
  from eligible
 ), grouped as (
  select call_id,rep_id,run_id,started_at,jsonb_agg(id order by anchor) event_ids,min(anchor) first_anchor,
   count(*) objections,count(*) filter(where interrupted) interruptions,count(interrupted) classified,
   case when bool_or(interrupted) then true
        when bool_and(complete) and count(interrupted)=count(*) then false end interrupted,
   case when bool_and(complete) and count(rep_s)=count(*) and count(buyer_s)=count(*)
    then round(100*sum(rep_s)/nullif(sum(rep_s+buyer_s),0),4) end talk_share_pct,
   round((percentile_cont(0.5) within group(order by pause))::numeric,4) pause_seconds,count(pause) pauses
  from events group by call_id,rep_id,run_id,started_at
 ), points as materialized (
  select g.*,b.booked,b.outcome_ids from grouped g left join lateral (
   select case when count(distinct outcome)=1 then bool_or(outcome='next_step_booked') end booked,
    jsonb_agg(id order by id) outcome_ids
   from coaching_recorded_outcomes
   where organization_id=p_org and call_id=g.call_id and verification='manager_recorded'
    and outcome in ('next_step_booked','next_step_not_booked')
    and occurred_at>=g.started_at and occurred_at<=now()
  ) b on true
 ), cohorts as (
  select k.interrupted,count(p.call_id) calls,count(p.booked) known,count(*) filter(where p.booked) booked,
   count(p.call_id)-count(p.booked) unknown,
   round(100.0*count(*) filter(where p.booked)/nullif(count(p.booked),0),4) booked_pct
  from (values(true),(false),(null::boolean)) k(interrupted)
  left join points p on p.interrupted is not distinct from k.interrupted group by k.interrupted
 ), patterns as (
  select rep_id,topic,count(*) objections,count(distinct call_id) calls,
   count(*) filter(where not observed) missed_clarifications,
   count(*) filter(where interrupted) interruptions,count(interrupted) classified,
   count(*) filter(where (w->>'overlap')::boolean and shared=1) as overlap_count,
   count(*) filter(where w->>'repeatedAt' is not null) verified_repeats,
   count(pause) pauses,round((percentile_cont(0.5) within group(order by pause))::numeric,4) median_pause_seconds,
   count(*)>=15 and count(distinct call_id)>=3 sample_adequate,
   jsonb_agg(id order by started_at desc,call_id,anchor desc) event_ids
  from events group by rep_id,topic
 )
 select jsonb_build_object(
  'start',p_since,'end',p_until,'calls',count(*),'objections',coalesce(sum(objections),0),
  'talkShareCalls',count(talk_share_pct),'medianTalkSharePct',round((percentile_cont(0.5) within group(order by talk_share_pct))::numeric,4),
  'pauses',coalesce(sum(pauses),0),'medianPauseSeconds',(select round((percentile_cont(0.5) within group(order by pause))::numeric,4) from events),
  'interruptions',coalesce(sum(interruptions),0),'classified',coalesce(sum(classified),0),
  'knownBookings',count(booked),'booked',count(*) filter(where booked),
  'points',coalesce(jsonb_agg(to_jsonb(points) order by started_at,call_id),'[]'),
  'cohorts',(select jsonb_agg(to_jsonb(cohorts) order by interrupted desc nulls last) from cohorts),
  'patterns',coalesce((select jsonb_agg(to_jsonb(patterns) order by rep_id,topic) from patterns),'[]'),
  'limitation','Selected reviewed clarification opportunities on dated calls. Timing estimates cover the buyer cue and immediate cited response. Booking associations are descriptive and cannot establish causation.'
 ) into report from points;
 return report;
end $$;
revoke all on function public.coaching_objection_report(uuid,timestamptz,timestamptz,uuid) from public,anon;
grant execute on function public.coaching_objection_report(uuid,timestamptz,timestamptz,uuid) to authenticated;

-- Reuse the reviewed, idempotent objective lifecycle and its participant-only
-- acknowledgment. The sample target and the pause target have different units.
alter table public.coaching_objectives add column pause_target_seconds numeric
 check(pause_target_seconds>0 and pause_target_seconds<'Infinity'::numeric),
 add column pause_baseline_points jsonb;

-- A count of clarification opportunities alone cannot complete a timed objective.
create function public.check_pause_sample() returns trigger language plpgsql security definer
 set search_path=public,pg_temp as $$
declare sample jsonb;
begin
 if new.pause_target_seconds is not null and not coaching_can_view_rep(new.organization_id,new.participant_ids[1]) then
  raise exception 'Pause assignment unavailable' using errcode='42501';
 end if;
 if new.pause_target_seconds is not null and new.status in ('review','completed') then
  sample=coaching_objection_report(new.organization_id,coalesce(new.followup_window_start,new.observation_start),
    least(coalesce(new.followup_window_end,new.observation_end),now()),new.participant_ids[1]);
  if (sample->>'pauses')::integer<new.target_eligible then
   raise exception 'The planned sample of measured pauses is incomplete';
  end if;
  if new.status='completed' then
   new.result=new.result||jsonb_build_object('pauseTargetSeconds',new.pause_target_seconds,
     'objections',sample-'points'-'patterns');
  end if;
 end if;
 return new;
end $$;
create trigger check_pause_sample before update of status on public.coaching_objectives
 for each row execute function public.check_pause_sample();

-- Keep the original write receipt and version checks. Validate and attach
-- the optional target in the same transaction only for a new assignment.
alter function public.save_coaching_objective(uuid,uuid,integer,jsonb,uuid) rename to save_coaching_objective_core;
revoke all on function public.save_coaching_objective_core(uuid,uuid,integer,jsonb,uuid) from public,anon,authenticated;
create function public.save_coaching_objective(p_org uuid,p_id uuid,p_version integer,p_input jsonb,p_key uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare saved jsonb; target numeric; o coaching_objectives; baseline_report jsonb;
begin
 saved=save_coaching_objective_core(p_org,p_id,p_version,p_input,p_key);
 if not (p_input ? 'pauseTargetSeconds') then return saved; end if;
 select * into o from coaching_objectives where id=p_id and organization_id=p_org for update;
 if p_version is distinct from 0 or p_input->>'status' is distinct from 'assigned' or cardinality(o.participant_ids)<>1
   or not coaching_can_view_rep(p_org,o.participant_ids[1])
   or not can_manage_coaching_objective(p_org,o.participant_ids)
   or not exists(select 1 from coaching_behavior_definitions d where d.id=o.definition_id
     and d.organization_id=p_org and d.source_family='canonical' and d.behavior_key='clarification')
   or jsonb_typeof(p_input->'pauseTargetSeconds') is distinct from 'number'
 then raise exception 'A pause target requires one managed rep and a reviewed clarification assignment'; end if;
 if o.pause_target_seconds is not null then return saved; end if;
 target=(p_input->>'pauseTargetSeconds')::numeric;
 baseline_report=coaching_objection_report(p_org,(o.baseline->'period'->>'start')::timestamptz,
    (o.baseline->'period'->>'end')::timestamptz,o.participant_ids[1]);
 update coaching_objectives set pause_target_seconds=target,pause_baseline_points=baseline_report->'points',
  baseline=baseline||jsonb_build_object('objections',baseline_report-'points'-'patterns')
  where id=p_id;
 update coaching_objective_participants set baseline=baseline||jsonb_build_object('objections',baseline_report-'points'-'patterns')
  where objective_id=p_id;
 return finish_coaching_write(p_org,p_key,coaching_objective_projection(p_id));
end $$;
revoke all on function public.save_coaching_objective(uuid,uuid,integer,jsonb,uuid) from public,anon;
grant execute on function public.save_coaching_objective(uuid,uuid,integer,jsonb,uuid) to authenticated;

create or replace function public.coaching_objective_projection(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare o public.coaching_objectives; own_rep uuid; managed boolean; participants uuid[]; base jsonb; follow_up jsonb;
begin
 select * into o from coaching_objectives where id=p_id;
 if o.id is null or not public.coaching_session_verified() or not public.is_org_member(o.organization_id,auth.uid()) then return null; end if;
 managed=can_manage_coaching_objective(o.organization_id,o.participant_ids);
 select id into own_rep from reps where organization_id=o.organization_id and user_id=auth.uid() and id=any(o.participant_ids);
 if not managed and own_rep is null then return null; end if;
 participants=case when managed then o.participant_ids else array[own_rep] end;
 if o.pause_target_seconds is not null and not coaching_can_view_rep(o.organization_id,o.participant_ids[1]) then return null; end if;
 if managed then base=o.baseline; else select baseline into base from coaching_objective_participants where objective_id=o.id and rep_id=own_rep; end if;
 if o.status not in ('draft','assigned','accepted') then
  follow_up=measure_coaching_behavior(o.definition_id,participants,coalesce(o.followup_window_start,o.observation_start),least(coalesce(o.followup_window_end,o.observation_end),now()));
 end if;
 return jsonb_build_object('id',o.id,'version',o.version,'title',o.title,'definitionId',o.definition_id,'behavior',(select behavior_key from coaching_behavior_definitions where id=o.definition_id),'participantIds',participants,'baseline',base,'followUp',follow_up,
  'pauseTargetSeconds',o.pause_target_seconds,
  'acknowledgedAt',case when cardinality(participants)=1 then
   (select acknowledged_at from coaching_objective_participants where objective_id=o.id and rep_id=participants[1]) end,
  'targetEligible',o.target_eligible,'status',o.status,'observationStart',o.observation_start,'observationEnd',o.observation_end,'history',o.history,'result',case when managed then o.result else null end,
  'resultHistory',case when managed then o.result_history else '[]'::jsonb end,
  'scope',case when managed then 'authorized_cohort' else 'personal_projection' end,
  'activeWindowEnd',coalesce(o.followup_window_end,o.observation_end),
  'acknowledged',exists(select 1 from coaching_objective_participants where objective_id=o.id and rep_id=own_rep and acknowledged_at is not null),
  'canManage',managed);
end $$;

-- Remove inaccessible assignments before pagination, including excluded reps.
create or replace function public.list_coaching_objectives(p_org uuid,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not coaching_session_verified() or not is_org_member(p_org,auth.uid()) then
  raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Invalid objective page'; end if;
 select coalesce(jsonb_agg(x.value order by x.created_at desc,x.id),'[]'::jsonb) into result from (
  select o.id,o.created_at,coaching_objective_projection(o.id) value from coaching_objectives o
  where o.organization_id=p_org and (o.pause_target_seconds is null or coaching_can_view_rep(p_org,o.participant_ids[1]))
    and (can_manage_coaching_objective(p_org,o.participant_ids) or exists(
      select 1 from reps where id=any(o.participant_ids) and user_id=auth.uid() and organization_id=p_org))
  order by o.created_at desc,o.id offset p_offset limit 50) x;
 return result;
end $$;

-- The baseline is frozen at assignment. Observation starts only after
-- acceptance and the manager's start action. Never include later calls after completion.
create function public.coaching_objection_progress(p_org uuid,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare o coaching_objectives; projection jsonb; original jsonb; refreshed jsonb; measured jsonb;
 start_at timestamptz; end_at timestamptz; acknowledged timestamptz;
begin
 select * into o from coaching_objectives where organization_id=p_org and id=p_id;
 projection=coaching_objective_projection(o.id);
 if projection is null or o.pause_target_seconds is null then
  raise exception 'Pause assignment unavailable' using errcode='42501'; end if;
 acknowledged=(projection->>'acknowledgedAt')::timestamptz;
 original=o.baseline->'objections';
 refreshed=coaching_objection_report(p_org,(original->>'start')::timestamptz,(original->>'end')::timestamptz,o.participant_ids[1]);
 start_at=coalesce(o.followup_window_start,o.observation_start);
 end_at=least(coalesce(o.followup_window_end,o.observation_end),now(),
  case when o.status='completed' then o.updated_at end);
 if acknowledged is not null and o.status not in ('draft','assigned','accepted') and end_at>start_at and start_at>=acknowledged then
  measured=coaching_objection_report(p_org,start_at,end_at,o.participant_ids[1]);
 end if;
 return jsonb_build_object('objectiveId',o.id,'status',o.status,'targetSeconds',o.pause_target_seconds,
  'acknowledgedAt',acknowledged,'baselineChanged',o.pause_baseline_points is distinct from refreshed->'points',
  'before',case when o.pause_baseline_points=refreshed->'points' then refreshed end,'after',measured,
  'limitation','Medians describe measured samples only. A change in timing or outcomes cannot establish a coaching effect.');
end $$;
revoke all on function public.coaching_objection_progress(uuid,uuid) from public,anon;
grant execute on function public.coaching_objection_progress(uuid,uuid) to authenticated;
