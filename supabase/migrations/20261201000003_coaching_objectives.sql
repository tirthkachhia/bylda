-- All write receipts are committed in the same transaction as their effects.
-- A lost HTTP response can be reconciled by the original user/key without replaying a write.
create table public.coaching_action_receipts(
 organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 idempotency_key uuid not null,kind text not null,request jsonb not null,result jsonb,
 status text not null default 'executing' check(status in ('executing','success')),
 created_at timestamptz not null default now(),primary key(organization_id,user_id,idempotency_key)
);
alter table public.coaching_action_receipts enable row level security;
create policy own_action_receipts on public.coaching_action_receipts for select to authenticated
using(user_id=auth.uid() and public.coaching_session_verified() and public.is_org_member(organization_id,auth.uid()));
revoke all on public.coaching_action_receipts from public,anon,authenticated;
grant all on public.coaching_action_receipts to service_role;
create function public.begin_coaching_write(p_org uuid,p_key uuid,p_kind text,p_request jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare receipt public.coaching_action_receipts;
begin
 if p_key is null or not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then
  raise exception 'Verified workspace access and an idempotency key are required' using errcode='42501'; end if;
 insert into coaching_action_receipts(organization_id,user_id,idempotency_key,kind,request) values(p_org,auth.uid(),p_key,p_kind,p_request)
 on conflict do nothing;
 select * into receipt from coaching_action_receipts where organization_id=p_org and user_id=auth.uid() and idempotency_key=p_key for update;
 if receipt.kind<>p_kind or receipt.request is distinct from p_request then raise exception 'Idempotency key belongs to a different action' using errcode='22023'; end if;
 return receipt.result;
end $$;
create function public.finish_coaching_write(p_org uuid,p_key uuid,p_result jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update coaching_action_receipts set result=p_result,status='success' where organization_id=p_org and user_id=auth.uid() and idempotency_key=p_key;
 return p_result;
end $$;
revoke all on function public.begin_coaching_write(uuid,uuid,text,jsonb),public.finish_coaching_write(uuid,uuid,jsonb) from public,anon,authenticated;

-- No implicit five-axis mapping is seeded. An authorized methodology owner publishes a
-- versioned source rule explicitly. Existing three-family evidence remains usable on its own.
create table public.coaching_behavior_definitions(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id) on delete cascade,
 behavior_key text not null check(behavior_key in ('discovery','clarification','listening','premature','next-step')),
 version integer not null check(version>0),label text not null,definition text not null,
 source_family text not null check(source_family in ('discovery_recommendation','objection_resolution','commitment_next_step')),
 source_stages text[] not null default '{}',minimum_events integer not null check(minimum_events>=5),minimum_calls integer not null check(minimum_calls>=3),
 approved_by uuid not null references auth.users(id),created_at timestamptz not null default now(),unique(organization_id,behavior_key,version)
);
alter table public.coaching_behavior_definitions enable row level security;
create policy definitions_read on public.coaching_behavior_definitions for select to authenticated
using(public.coaching_session_verified() and public.is_org_member(organization_id,auth.uid()));
revoke all on public.coaching_behavior_definitions from public,anon,authenticated;
grant select on public.coaching_behavior_definitions to authenticated;
grant all on public.coaching_behavior_definitions to service_role;
create function public.publish_coaching_behavior_definition(p_org uuid,p_key text,p_label text,p_definition text,p_family text,p_stages text[],p_minimum_events integer,p_minimum_calls integer)
returns public.coaching_behavior_definitions language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.coaching_behavior_definitions; next_version integer;
begin
 if not public.coaching_session_verified() or not public.is_org_admin(p_org,auth.uid()) then raise exception 'Owner or admin methodology approval required' using errcode='42501'; end if;
 if p_label is null or length(trim(p_label)) not between 1 and 200 or p_definition is null or length(trim(p_definition)) not between 8 and 4000
  or p_minimum_events is null or p_minimum_events not between 5 and 10000 or p_minimum_calls is null or p_minimum_calls not between 3 and 1000
  or p_stages is null or exists(select 1 from unnest(p_stages) s where s not in ('discovery','recommendation','decision','application','follow_up','service')) then
  raise exception 'Provide a definition, source rule and supported evidence minimums' using errcode='22023'; end if;
 -- Serializing on the organization avoids racing version allocation.
 perform 1 from organizations where id=p_org for update;
 select coalesce(max(version),0)+1 into next_version from coaching_behavior_definitions where organization_id=p_org and behavior_key=p_key;
 insert into coaching_behavior_definitions(organization_id,behavior_key,version,label,definition,source_family,source_stages,minimum_events,minimum_calls,approved_by)
 values(p_org,p_key,next_version,trim(p_label),trim(p_definition),p_family,p_stages,p_minimum_events,p_minimum_calls,auth.uid()) returning * into d;
 return d;
end $$;
revoke all on function public.publish_coaching_behavior_definition(uuid,text,text,text,text,text[],integer,integer) from public,anon;
grant execute on function public.publish_coaching_behavior_definition(uuid,text,text,text,text,text[],integer,integer) to authenticated;
create trigger definitions_audit after insert on public.coaching_behavior_definitions for each row execute function public.audit_coaching_change();

create function public.measure_coaching_behavior(p_definition uuid,p_reps uuid[],p_start timestamptz,p_end timestamptz)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 with definition as(select * from coaching_behavior_definitions where id=p_definition),
 latest as(select distinct on(r.call_id) r.* from coaching_analysis_runs r,definition d
  where r.organization_id=d.organization_id and r.rep_id=any(p_reps) and r.call_occurred_at>=p_start and r.call_occurred_at<p_end
  order by r.call_id,r.started_at desc,r.id desc),
 eligible as(select e.id,e.call_id,e.rep_id,e.result,e.run_id,r.call_occurred_at,
  case when r.prompt_version is null or r.taxonomy_version is null or coalesce(r.analysis->'context'->>'objective','unknown')='unknown' or coalesce(r.analysis->'context'->>'constraints','unknown') in ('','unknown') or coalesce(e.assessment->>'stage','unknown')='unknown' then null
  else jsonb_build_array(r.prompt_version,r.taxonomy_version,r.models,r.playbook_version_id,e.assessment->>'stage',lower(trim(r.analysis->'context'->>'objective')),lower(trim(r.analysis->'context'->>'constraints')))::text end as context_key
  from coaching_behavior_events e join latest r on r.id=e.run_id join definition d on d.organization_id=e.organization_id
  where e.family=d.source_family and (cardinality(d.source_stages)=0 or e.assessment->>'stage'=any(d.source_stages))
   and e.opportunity='eligible' and e.result in ('strength','concern','mixed') and e.assessment->>'confidence' in ('medium','high') and r.analysis->'coverage'->>'complete'='true'
   and not exists(select 1 from coaching_behavior_disputes x where x.event_id=e.id and x.status<>'upheld')
   and not exists(select 1 from coaching_behavior_feedback f where f.event_id=e.id and f.accuracy='incorrect'
    and not exists(select 1 from coaching_behavior_feedback f2 where f2.event_id=f.event_id and f2.reviewed_by=f.reviewed_by and (f2.created_at,f2.id)>(f.created_at,f.id)))),
 totals as(select count(*) n,count(*) filter(where result='strength') observed,count(distinct call_id) calls,count(distinct context_key) contexts,count(*) filter(where context_key is null) unknown_contexts,
  coalesce(jsonb_agg(id order by call_occurred_at,id),'[]'::jsonb) event_ids,coalesce(jsonb_agg(distinct rep_id),'[]'::jsonb) cohort_ids,coalesce(jsonb_agg(distinct context_key) filter(where context_key is not null),'[]'::jsonb) context_keys from eligible)
 select jsonb_build_object('observed',t.observed,'eligible',t.n,'calls',t.calls,'eventIds',t.event_ids,'contextKeys',t.context_keys,'cohortIds',t.cohort_ids,
  'definitionId',d.id,'definitionVersion',d.version,'rateAvailable',t.n>=d.minimum_events and t.calls>=d.minimum_calls and t.contexts=1 and t.unknown_contexts=0,
  'period',jsonb_build_object('start',p_start,'end',p_end,'label','Recorded source window'),
  'limitation','Selected model-extracted opportunities, not exhaustive exposure. Partial, unobservable, disputed and incorrect readings are excluded. Observational evidence is not causal.')
 from totals t cross join definition d
$$;
revoke all on function public.measure_coaching_behavior(uuid,uuid[],timestamptz,timestamptz) from public,anon,authenticated;

create table public.coaching_objectives(
 id uuid primary key,organization_id uuid not null references public.organizations(id) on delete cascade,
 definition_id uuid not null references public.coaching_behavior_definitions(id),title text not null check(length(trim(title)) between 1 and 300),
 participant_ids uuid[] not null,created_by uuid not null references auth.users(id),
 version integer not null default 1,status text not null check(status in ('draft','assigned','accepted','observing','review','completed','follow-up','monitoring','disputed')),
 baseline jsonb not null,observation_start timestamptz not null,observation_end timestamptz not null,target_eligible integer not null check(target_eligible between 1 and 10000),
 result jsonb,result_history jsonb not null default '[]',followup_window_start timestamptz,followup_window_end timestamptz,
 history jsonb not null default '[]',created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.coaching_objective_participants(
 objective_id uuid not null references public.coaching_objectives(id) on delete cascade,
 rep_id uuid not null references public.reps(id) on delete cascade,baseline jsonb not null,acknowledged_at timestamptz,primary key(objective_id,rep_id)
);
alter table public.coaching_objectives enable row level security;
alter table public.coaching_objective_participants enable row level security;
-- Reads are projected by RPC: cohort managers receive the frozen cohort, reps receive
-- only their own frozen baseline and observations, even for a multi-rep objective.
revoke all on public.coaching_objectives,public.coaching_objective_participants from public,anon,authenticated;
grant all on public.coaching_objectives,public.coaching_objective_participants to service_role;
create function public.can_manage_coaching_objective(p_org uuid,p_reps uuid[]) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select public.coaching_session_verified() and public.is_org_member(p_org,auth.uid()) and cardinality(p_reps)>0 and not exists(
 select 1 from unnest(p_reps) r where not exists(select 1 from reps where id=r and organization_id=p_org) or not public.coaching_can_manage_rep(p_org,r))
$$;
revoke all on function public.can_manage_coaching_objective(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.can_manage_coaching_objective(uuid,uuid[]) to authenticated;

create function public.coaching_objective_projection(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare o public.coaching_objectives; own_rep uuid; managed boolean; participants uuid[]; base jsonb; follow_up jsonb;
begin
 select * into o from coaching_objectives where id=p_id;
 if o.id is null or not public.coaching_session_verified() or not public.is_org_member(o.organization_id,auth.uid()) then return null; end if;
 managed=can_manage_coaching_objective(o.organization_id,o.participant_ids);
 select id into own_rep from reps where organization_id=o.organization_id and user_id=auth.uid() and id=any(o.participant_ids);
 if not managed and own_rep is null then return null; end if;
 participants=case when managed then o.participant_ids else array[own_rep] end;
 if managed then base=o.baseline; else select baseline into base from coaching_objective_participants where objective_id=o.id and rep_id=own_rep; end if;
 if o.status not in ('draft','assigned','accepted') then
  follow_up=measure_coaching_behavior(o.definition_id,participants,coalesce(o.followup_window_start,o.observation_start),least(coalesce(o.followup_window_end,o.observation_end),now()));
 end if;
 return jsonb_build_object('id',o.id,'version',o.version,'title',o.title,'definitionId',o.definition_id,'behavior',(select behavior_key from coaching_behavior_definitions where id=o.definition_id),'participantIds',participants,'baseline',base,'followUp',follow_up,
  'targetEligible',o.target_eligible,'status',o.status,'observationStart',o.observation_start,'observationEnd',o.observation_end,'history',o.history,'result',case when managed then o.result else null end,
  'resultHistory',case when managed then o.result_history else '[]'::jsonb end,
  'scope',case when managed then 'authorized_cohort' else 'personal_projection' end,
  'activeWindowEnd',coalesce(o.followup_window_end,o.observation_end),
  'acknowledged',exists(select 1 from coaching_objective_participants where objective_id=o.id and rep_id=own_rep and acknowledged_at is not null),
  'canManage',managed);
end $$;
revoke all on function public.coaching_objective_projection(uuid) from public,anon,authenticated;
create function public.list_coaching_objectives(p_org uuid,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_offset<0 or p_offset>100000 then raise exception 'Invalid objective page'; end if;
 select coalesce(jsonb_agg(x.value order by x.created_at desc,x.id),'[]'::jsonb) into result from (
 select o.id,o.created_at,coaching_objective_projection(o.id) value from coaching_objectives o where o.organization_id=p_org
  and (can_manage_coaching_objective(p_org,o.participant_ids) or exists(select 1 from reps where id=any(o.participant_ids) and user_id=auth.uid() and organization_id=p_org))
 order by o.created_at desc,o.id offset p_offset limit 50) x;
 return result;
end $$;
revoke all on function public.list_coaching_objectives(uuid,integer) from public,anon;
grant execute on function public.list_coaching_objectives(uuid,integer) to authenticated;

create function public.preview_coaching_objective(p_org uuid,p_definition uuid,p_reps uuid[]) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare d public.coaching_behavior_definitions; own_rep uuid;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 select * into d from coaching_behavior_definitions where id=p_definition and organization_id=p_org;
 select id into own_rep from reps where organization_id=p_org and user_id=auth.uid();
 if d.id is null or p_reps is null or cardinality(p_reps) not between 1 and 100 then raise exception 'Choose an approved definition and participants'; end if;
 if not can_manage_coaching_objective(p_org,p_reps) and not (own_rep is not null and p_reps=array[own_rep]) then raise exception 'Participant scope is not authorized' using errcode='42501'; end if;
 return measure_coaching_behavior(d.id,p_reps,now()-interval '60 days',now());
end $$;
revoke all on function public.preview_coaching_objective(uuid,uuid,uuid[]) from public,anon;
grant execute on function public.preview_coaching_objective(uuid,uuid,uuid[]) to authenticated;

create function public.save_coaching_objective(p_org uuid,p_id uuid,p_version integer,p_input jsonb,p_key uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.coaching_objectives; d public.coaching_behavior_definitions; participants uuid[]; r uuid; own_rep uuid; saved jsonb; request jsonb; next_status text; sample jsonb; frozen_base jsonb; refreshed_base jsonb; comparable boolean; start_at timestamptz; until_at timestamptz;
begin
 request=jsonb_build_object('id',p_id,'version',p_version,'input',p_input);
 saved=begin_coaching_write(p_org,p_key,'save-objective',request);
 if saved is not null then
  if coaching_objective_projection(p_id) is null then raise exception 'Objective access was revoked' using errcode='42501'; end if;
  return coaching_objective_projection(p_id);
 end if;
 select * into o from coaching_objectives where id=p_id for update;
 if o.id is null then
  if p_version is distinct from 0 then raise exception 'New objectives require version zero' using errcode='40001'; end if;
  select * into d from coaching_behavior_definitions where id=(p_input->>'definitionId')::uuid and organization_id=p_org;
  if d.id is null then raise exception 'An approved behavior definition is required' using errcode='22023'; end if;
  select array_agg(distinct value::uuid) into participants from jsonb_array_elements_text(p_input->'participantIds');
  if participants is null or cardinality(participants) not between 1 and 100 then raise exception 'Choose authorized participants'; end if;
  select id into own_rep from reps where organization_id=p_org and user_id=auth.uid();
  if not can_manage_coaching_objective(p_org,participants) and not (participants=array[own_rep] and own_rep is not null) then raise exception 'Participant scope is not authorized' using errcode='42501'; end if;
  next_status=coalesce(p_input->>'status','draft');
  if next_status not in ('draft','assigned') or (next_status='assigned' and not can_manage_coaching_objective(p_org,participants)) then raise exception 'Review assignment before assigning'; end if;
  if next_status='assigned' and coalesce((p_input->>'reviewed')::boolean,false) is not true then raise exception 'Review the assignment before confirming'; end if;
  start_at=clock_timestamp();until_at=(p_input->>'observationEnd')::timestamptz;
  if until_at is null or not isfinite(until_at) or until_at<=start_at or until_at>start_at+interval '180 days' then raise exception 'Choose an observation end within 180 days'; end if;
  if (p_input->>'targetEligible')::integer<d.minimum_events then raise exception 'The sample target is below the approved evidence minimum'; end if;
  frozen_base=measure_coaching_behavior(d.id,participants,start_at-interval '60 days',start_at);
  if p_input ? 'baselineEventIds' and p_input->'baselineEventIds' is distinct from frozen_base->'eventIds' then raise exception 'Baseline evidence changed; review the new source sample' using errcode='40001'; end if;
  insert into coaching_objectives(id,organization_id,definition_id,title,participant_ids,created_by,status,baseline,observation_start,observation_end,target_eligible,history)
  values(p_id,p_org,d.id,trim(p_input->>'title'),participants,auth.uid(),next_status,frozen_base,start_at,until_at,(p_input->>'targetEligible')::integer,jsonb_build_array(jsonb_build_object('status',next_status,'at',start_at))) returning * into o;
  foreach r in array participants loop
   insert into coaching_objective_participants(objective_id,rep_id,baseline) values(o.id,r,measure_coaching_behavior(d.id,array[r],start_at-interval '60 days',start_at));
  end loop;
 else
  if o.organization_id<>p_org or not can_manage_coaching_objective(p_org,o.participant_ids) then raise exception 'Authorized cohort manager required' using errcode='42501'; end if;
  if o.version is distinct from p_version then raise exception 'Objective changed; reload before saving' using errcode='40001'; end if;
  next_status=p_input->>'status';
  if next_status='assigned' and coalesce((p_input->>'reviewed')::boolean,false) is not true then raise exception 'Review the assignment before confirming'; end if;
  if not ((o.status='draft' and next_status='assigned') or (o.status='accepted' and next_status='observing') or (o.status='observing' and next_status='review') or (o.status='review' and next_status in ('completed','observing'))
   or (o.status='completed' and next_status='follow-up') or (o.status='follow-up' and next_status='monitoring') or (o.status='monitoring' and next_status='review') or (o.status='disputed' and next_status='review')) then
   raise exception 'Objective is not ready for this transition' using errcode='22023'; end if;
  if o.status='accepted' and next_status='observing' then
   if o.observation_end<=now() then raise exception 'The observation window has expired'; end if;
   o.observation_start=clock_timestamp();
  end if;
  if o.status='completed' and next_status='follow-up' then
   o.followup_window_start=clock_timestamp();o.followup_window_end=coalesce((p_input->>'observationEnd')::timestamptz,now()+interval '42 days');
   if not isfinite(o.followup_window_end) or o.followup_window_end<=now() or o.followup_window_end>now()+interval '180 days' then raise exception 'Choose a future follow-up end within 180 days'; end if;
   o.result_history=o.result_history||jsonb_build_array(o.result);
  end if;
  sample=measure_coaching_behavior(o.definition_id,o.participant_ids,coalesce(o.followup_window_start,o.observation_start),least(coalesce(o.followup_window_end,o.observation_end),now()));
  if next_status in ('review','completed') and coalesce((sample->>'eligible')::integer,0)<o.target_eligible then raise exception 'The planned eligible sample is incomplete'; end if;
  if next_status='completed' then
   refreshed_base=measure_coaching_behavior(o.definition_id,o.participant_ids,(o.baseline->'period'->>'start')::timestamptz,(o.baseline->'period'->>'end')::timestamptz);
   comparable=coalesce((sample->>'rateAvailable')::boolean,false) and coalesce((o.baseline->>'rateAvailable')::boolean,false)
    and sample->'contextKeys'=o.baseline->'contextKeys'
    and sample->'cohortIds'=o.baseline->'cohortIds'
    and refreshed_base->'eventIds'=o.baseline->'eventIds'
    and not exists(select 1 from jsonb_array_elements_text(o.baseline->'eventIds') x join coaching_behavior_disputes b on b.event_id=x.value::uuid where b.status<>'upheld');
   o.result=jsonb_build_object('conclusion',case when comparable then 'descriptive_comparison' else 'no_conclusion' end,'baseline',o.baseline,'followUp',sample,'limitation','No control group; coaching causation is not established. Context or evidence changes can prevent comparison.');
  end if;
  update coaching_objectives set status=next_status,version=version+1,result=o.result,result_history=o.result_history,observation_start=o.observation_start,followup_window_start=o.followup_window_start,followup_window_end=o.followup_window_end,updated_at=clock_timestamp(),history=history||jsonb_build_array(jsonb_build_object('status',next_status,'at',clock_timestamp())) where id=o.id returning * into o;
 end if;
 return finish_coaching_write(p_org,p_key,coaching_objective_projection(o.id));
end $$;
revoke all on function public.save_coaching_objective(uuid,uuid,integer,jsonb,uuid) from public,anon;
grant execute on function public.save_coaching_objective(uuid,uuid,integer,jsonb,uuid) to authenticated;

create function public.acknowledge_coaching_objective(p_org uuid,p_id uuid,p_version integer,p_key uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.coaching_objectives; own_rep uuid; saved jsonb;
begin
 saved=begin_coaching_write(p_org,p_key,'acknowledge-objective',jsonb_build_object('id',p_id,'version',p_version));
 if saved is not null then
  if coaching_objective_projection(p_id) is null then raise exception 'Objective access was revoked' using errcode='42501'; end if;
  return coaching_objective_projection(p_id);
 end if;
 select * into o from coaching_objectives where id=p_id and organization_id=p_org for update;
 select id into own_rep from reps where organization_id=p_org and user_id=auth.uid() and id=any(o.participant_ids);
 if own_rep is null or o.id is null then raise exception 'Only an assigned participant can acknowledge this objective' using errcode='42501'; end if;
 if o.version is distinct from p_version then raise exception 'Objective changed; reload before acknowledging' using errcode='40001'; end if;
 if o.status<>'assigned' then raise exception 'Only an assigned objective can be acknowledged'; end if;
 update coaching_objective_participants set acknowledged_at=clock_timestamp() where objective_id=o.id and rep_id=own_rep;
 update coaching_objectives set version=version+1,status=case when not exists(select 1 from coaching_objective_participants where objective_id=o.id and acknowledged_at is null) then 'accepted' else 'assigned' end,updated_at=clock_timestamp() where id=o.id;
 return finish_coaching_write(p_org,p_key,coaching_objective_projection(o.id));
end $$;
revoke all on function public.acknowledge_coaching_objective(uuid,uuid,integer,uuid) from public,anon;
grant execute on function public.acknowledge_coaching_objective(uuid,uuid,integer,uuid) to authenticated;
create trigger objectives_audit after insert or update on public.coaching_objectives for each row execute function public.audit_coaching_change();

create function public.coaching_action_status(p_org uuid,p_key uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r public.coaching_action_receipts; projected jsonb;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 select * into r from coaching_action_receipts where organization_id=p_org and user_id=auth.uid() and idempotency_key=p_key;
 if r.idempotency_key is null then return null; end if;
 if r.kind in ('save-objective','acknowledge-objective') then
  projected=coaching_objective_projection((r.result->>'id')::uuid);
  if projected is null then raise exception 'Action scope is no longer authorized' using errcode='42501'; end if;
 else raise exception 'Action status is unavailable'; end if;
 return jsonb_build_object('status',r.status,'result',projected);
end $$;
revoke all on function public.coaching_action_status(uuid,uuid) from public,anon;
grant execute on function public.coaching_action_status(uuid,uuid) to authenticated;
