-- Five independent observable rules. Product defaults have explicit provenance;
-- no workspace owner is falsely recorded as approving a system-installed rule.
alter table public.coaching_behavior_definitions drop constraint coaching_behavior_definitions_source_family_check;
alter table public.coaching_behavior_definitions add constraint coaching_behavior_definitions_source_family_check check(source_family in ('discovery_recommendation','objection_resolution','commitment_next_step','canonical'));
alter table public.coaching_behavior_definitions alter column approved_by drop not null;
alter table public.coaching_behavior_definitions add column origin text not null default 'workspace_approved' check(origin in ('workspace_approved','product_default'));
alter table public.coaching_behavior_definitions add column source_version text;
alter table public.coaching_behavior_definitions add constraint canonical_definition_provenance check((origin='workspace_approved' and approved_by is not null) or (origin='product_default' and approved_by is null and source_family='canonical' and source_version='canonical-v1'));
create function public.install_canonical_definitions(p_org uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare rule record; v integer;
begin
 perform 1 from organizations where id=p_org for update;
 for rule in select * from (values
  ('discovery','Needs discovery','Eligible: exploration of a buyer need, goal, constraint or current process before a recommendation. Observed: a relevant representative question elicits or clarifies it. Pitches, assumed needs and service-only exchanges do not count.'),
  ('clarification','Objection clarification','Eligible: an identifiable buyer concern with an observable representative response, not already clarified in supplied context. Observed: a question or interpretation check identifies the underlying concern before a substantive answer or pitch.'),
  ('listening','Active listening','Eligible: a meaningful buyer need, concern or preference followed by a representative response. Observed: a specific reflection or acknowledgment plus an understanding check or relevant follow-up. Generic okay, silence and inferred attention do not count.'),
  ('premature','Premature responses','Eligible: an unresolved buyer concern followed by a substantive response or attempt to advance. Observed: the representative answers, pitches or advances before clarifying the underlying concern. Clarification first is an observed non-occurrence. More frequent is not better.'),
  ('next-step','Next-step confirmation','Eligible: a future action is proposed or negotiated and both parties relevant turns are available. Observed: the representative confirms a specific action and the buyer explicitly accepts it. Truncated endings, unanswered proposals and unrelated acknowledgments do not establish an occurrence or non-occurrence.')
 ) as rules(key,label,definition) loop
  if not exists(select 1 from coaching_behavior_definitions where organization_id=p_org and behavior_key=rule.key and source_version='canonical-v1') then
   select coalesce(max(version),0)+1 into v from coaching_behavior_definitions where organization_id=p_org and behavior_key=rule.key;
   insert into coaching_behavior_definitions(organization_id,behavior_key,version,label,definition,source_family,source_stages,minimum_events,minimum_calls,approved_by,origin,source_version)
   values(p_org,rule.key,v,rule.label,rule.definition,'canonical','{}',5,3,null,'product_default','canonical-v1');
  end if;
 end loop;
end $$;
revoke all on function public.install_canonical_definitions(uuid) from public,anon,authenticated;
grant execute on function public.install_canonical_definitions(uuid) to service_role;
select public.install_canonical_definitions(id) from public.organizations;
create function public.install_new_workspace_canonical_definitions() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$ begin perform public.install_canonical_definitions(new.id);return new;end $$;
create trigger canonical_workspace_defaults after insert on public.organizations for each row execute function public.install_new_workspace_canonical_definitions();

create table public.coaching_canonical_runs(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references organizations(id) on delete cascade,
 call_id uuid not null references calls(id) on delete cascade,rep_id uuid references reps(id) on delete set null,
 transcript_id uuid not null references call_transcripts(id) on delete cascade,rule_version text not null check(rule_version='canonical-v1'),
 call_occurred_at timestamptz not null,started_at timestamptz not null,completed_at timestamptz not null default now(),
 source_snapshot jsonb not null,coverage jsonb not null,models jsonb not null,unique(id,organization_id)
);
create index canonical_runs_scope on public.coaching_canonical_runs(organization_id,rep_id,call_occurred_at);
create index canonical_runs_latest on public.coaching_canonical_runs(call_id,completed_at desc,id desc);
create table public.coaching_canonical_observations(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,run_id uuid not null,
 call_id uuid not null references calls(id) on delete cascade,rep_id uuid references reps(id) on delete set null,
 behavior_key text not null check(behavior_key in ('discovery','clarification','listening','premature','next-step')),
 anchor integer not null check(anchor>=0),observed boolean not null,stage text not null,
 opportunity text not null,explanation text not null,confidence text not null check(confidence in ('medium','high')),
 evidence jsonb not null,foreign key(run_id,organization_id) references coaching_canonical_runs(id,organization_id) on delete cascade,
 unique(run_id,behavior_key,anchor)
);
create index canonical_observations_run on public.coaching_canonical_observations(run_id,behavior_key);
create table public.coaching_canonical_jobs(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references organizations(id) on delete cascade,
 call_id uuid not null unique references calls(id) on delete cascade,rep_id uuid references reps(id) on delete set null,
 transcript_id uuid not null references call_transcripts(id) on delete cascade,source_snapshot jsonb not null,
 chunks integer not null check(chunks between 1 and 100),results jsonb not null default '[]',
 status text not null check(status in ('queued','processing','completed','failed')),lease_token uuid,lease_expires_at timestamptz,
 run_id uuid references coaching_canonical_runs(id) on delete set null,error_message text,
 started_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.coaching_canonical_disputes(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references organizations(id) on delete cascade,
 event_id uuid not null references coaching_canonical_observations(id) on delete cascade,
 opened_by uuid not null references auth.users(id),reason text not null check(length(trim(reason)) between 8 and 4000),
 status text not null default 'open' check(status in ('open','upheld','rejected')),resolution text,resolved_by uuid references auth.users(id),
 created_at timestamptz not null default now(),resolved_at timestamptz
);
alter table public.coaching_canonical_runs enable row level security;
alter table public.coaching_canonical_observations enable row level security;
alter table public.coaching_canonical_jobs enable row level security;
alter table public.coaching_canonical_disputes enable row level security;
create policy canonical_run_read on public.coaching_canonical_runs for select to authenticated using(public.coaching_session_verified() and public.coaching_can_view_call(organization_id,call_id) and (rep_id is null or public.coaching_can_view_rep(organization_id,rep_id)));
create policy canonical_observation_read on public.coaching_canonical_observations for select to authenticated using(exists(select 1 from coaching_canonical_runs r where r.id=run_id and r.organization_id=coaching_canonical_observations.organization_id));
create policy canonical_job_read on public.coaching_canonical_jobs for select to authenticated using(public.coaching_session_verified() and public.coaching_can_view_call(organization_id,call_id));
create policy canonical_dispute_read on public.coaching_canonical_disputes for select to authenticated using(exists(select 1 from coaching_canonical_observations e where e.id=event_id and e.organization_id=coaching_canonical_disputes.organization_id));
revoke all on public.coaching_canonical_runs,public.coaching_canonical_observations,public.coaching_canonical_jobs,public.coaching_canonical_disputes from public,anon,authenticated;
grant select on public.coaching_canonical_runs,public.coaching_canonical_observations,public.coaching_canonical_jobs,public.coaching_canonical_disputes to authenticated;
grant all on public.coaching_canonical_runs,public.coaching_canonical_observations,public.coaching_canonical_jobs,public.coaching_canonical_disputes to service_role;

-- A request performs one bounded chunk. Leases, retained chunks and an atomic final
-- publication make browser disconnects and queue retries safe without losing coverage.
create function public.claim_coaching_canonical(p_call uuid,p_transcript uuid,p_snapshot jsonb,p_chunks integer,p_force boolean default false)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.calls; t public.call_transcripts; j public.coaching_canonical_jobs; same_source boolean; token uuid=gen_random_uuid();
begin
 select * into c from calls where id=p_call for update;
 select * into t from call_transcripts where call_id=p_call and organization_id=c.organization_id order by created_at desc,id desc limit 1 for update;
 if c.id is null or t.id is distinct from p_transcript or p_chunks not between 1 and 100 or t.transcript_text is distinct from p_snapshot->>'transcript_text'
  or coalesce(t.structured_turns,'null'::jsonb) is distinct from coalesce(p_snapshot->'structured_turns','null'::jsonb) then raise exception 'Transcript changed before canonical analysis could start'; end if;
 select * into j from coaching_canonical_jobs where call_id=p_call for update;
 same_source=j.id is not null and j.transcript_id=t.id and j.source_snapshot=p_snapshot and j.rep_id is not distinct from c.rep_id and j.chunks=p_chunks;
 if same_source and j.status='completed' and not p_force then return jsonb_build_object('state','completed','runId',j.run_id); end if;
 if j.status='processing' and j.lease_expires_at>now() then return jsonb_build_object('state','busy'); end if;
 if j.id is null then
  insert into coaching_canonical_jobs(organization_id,call_id,rep_id,transcript_id,source_snapshot,chunks,status,lease_token,lease_expires_at)
  values(c.organization_id,c.id,c.rep_id,t.id,p_snapshot,p_chunks,'processing',token,now()+interval '2 minutes') returning * into j;
 else
  update coaching_canonical_jobs set organization_id=c.organization_id,rep_id=c.rep_id,transcript_id=t.id,source_snapshot=p_snapshot,chunks=p_chunks,
   results=case when same_source and status<>'completed' then results else '[]'::jsonb end,
   started_at=case when same_source and status<>'completed' then started_at else now() end,
   status='processing',lease_token=token,lease_expires_at=now()+interval '2 minutes',run_id=null,error_message=null,updated_at=now()
  where id=j.id returning * into j;
 end if;
 return jsonb_build_object('state','acquired','jobId',j.id,'token',token,'chunk',jsonb_array_length(j.results));
end $$;
create function public.complete_coaching_canonical_chunk(p_job uuid,p_token uuid,p_chunk integer,p_result jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare j public.coaching_canonical_jobs; c public.calls; t public.call_transcripts; combined jsonb; chunk jsonb; observation jsonb; run uuid; turn_count integer; withheld integer;
begin
 select * into j from coaching_canonical_jobs where id=p_job for update;
 if j.status is distinct from 'processing' or j.lease_token is distinct from p_token or j.lease_expires_at<=now() then raise exception 'Canonical analysis lease is no longer current' using errcode='40001'; end if;
 select * into c from calls where id=j.call_id for update;
 select * into t from call_transcripts where call_id=c.id and organization_id=c.organization_id order by created_at desc,id desc limit 1 for update;
 if t.id is distinct from j.transcript_id or t.transcript_text is distinct from j.source_snapshot->>'transcript_text' or c.rep_id is distinct from j.rep_id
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
    jsonb_build_object('context',observation->'context','rep',observation->'rep','buyer',observation->'buyer'));
  end loop;
 end loop;
 update coaching_canonical_jobs set results=combined,status='completed',run_id=run,lease_token=null,lease_expires_at=null,error_message=null,updated_at=now() where id=j.id;
 return jsonb_build_object('state','completed','runId',run);
end $$;
revoke all on function public.claim_coaching_canonical(uuid,uuid,jsonb,integer,boolean),public.complete_coaching_canonical_chunk(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.claim_coaching_canonical(uuid,uuid,jsonb,integer,boolean),public.complete_coaching_canonical_chunk(uuid,uuid,integer,jsonb) to service_role;

-- Only the newest complete run for the unchanged transcript and representative
-- supplies a denominator. A stale source, dispute or older run cannot inflate it.
create view public.coaching_current_canonical_observations as
with latest as(select distinct on(r.call_id) r.* from coaching_canonical_runs r join calls c on c.id=r.call_id and c.organization_id=r.organization_id
 join lateral(select * from call_transcripts where call_id=c.id and organization_id=c.organization_id order by created_at desc,id desc limit 1) t on t.id=r.transcript_id
 where r.rule_version='canonical-v1' and r.coverage->>'complete'='true' and r.rep_id is not distinct from c.rep_id
 and t.transcript_text=r.source_snapshot->>'transcript_text' and coalesce(t.structured_turns,'null'::jsonb)=coalesce(r.source_snapshot->'structured_turns','null'::jsonb)
 order by r.call_id,r.completed_at desc,r.id desc)
select e.*,r.call_occurred_at,r.rule_version from coaching_canonical_observations e join latest r on r.id=e.run_id
where not exists(select 1 from coaching_canonical_disputes d where d.event_id=e.id and d.status<>'upheld');
revoke all on public.coaching_current_canonical_observations from public,anon,authenticated;
grant select on public.coaching_current_canonical_observations to service_role;

alter function public.measure_coaching_behavior(uuid,uuid[],timestamptz,timestamptz) rename to measure_coaching_family_behavior;
create function public.measure_coaching_behavior(p_definition uuid,p_reps uuid[],p_start timestamptz,p_end timestamptz)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare d public.coaching_behavior_definitions; sample jsonb;
begin
 select * into d from coaching_behavior_definitions where id=p_definition;
 if d.source_family<>'canonical' then return public.measure_coaching_family_behavior(p_definition,p_reps,p_start,p_end); end if;
 select jsonb_build_object('observed',count(*) filter(where observed),'eligible',count(*),'calls',count(distinct call_id),
  'eventIds',coalesce(jsonb_agg(id order by call_occurred_at,id),'[]'), 'cohortIds',coalesce(jsonb_agg(distinct rep_id),'[]'),
  'contextKeys',coalesce(jsonb_agg(distinct rule_version),'[]'), 'rateAvailable',count(*)>0,
  'sampleAdequate',count(*)>=d.minimum_events and count(distinct call_id)>=d.minimum_calls,
  'definitionId',d.id,'definitionVersion',d.version,'period',jsonb_build_object('start',p_start,'end',p_end,'label','Selected source period'),
  'limitation','Frequency among independently verified detected opportunities. Small samples are shown with counts, not scores; at least 5 opportunities across 3 calls are required for pattern and period-change claims.') into sample
 from coaching_current_canonical_observations e where organization_id=d.organization_id and rep_id=any(p_reps) and behavior_key=d.behavior_key and rule_version=d.source_version
 and call_occurred_at>=p_start and call_occurred_at<p_end and (cardinality(d.source_stages)=0 or stage=any(d.source_stages));
 return sample;
end $$;
revoke all on function public.measure_coaching_behavior(uuid,uuid[],timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.measure_coaching_behavior(uuid,uuid[],timestamptz,timestamptz) to service_role;
create or replace function public.coaching_behavior_landscape(p_org uuid,p_since timestamptz,p_until timestamptz,p_rep uuid default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare selected_reps uuid[]; d public.coaching_behavior_definitions; current_sample jsonb; previous_sample jsonb; result jsonb='[]'; comparable boolean;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_since is null or p_until is null or not isfinite(p_since) or not isfinite(p_until) or p_until<=p_since or p_until-p_since>interval '180 days' then raise exception 'Choose a reporting window of up to 180 days'; end if;
 if p_rep is not null and not public.coaching_can_view_rep(p_org,p_rep) then raise exception 'Representative scope is not authorized' using errcode='42501'; end if;
 select coalesce(array_agg(id order by id),'{}'::uuid[]) into selected_reps from reps where organization_id=p_org and (p_rep is null or id=p_rep) and public.coaching_can_view_rep(p_org,id);
 for d in select distinct on(behavior_key) * from coaching_behavior_definitions where organization_id=p_org order by behavior_key,version desc loop
  current_sample=measure_coaching_behavior(d.id,selected_reps,p_since,p_until);
  previous_sample=measure_coaching_behavior(d.id,selected_reps,p_since-(p_until-p_since),p_since);
  comparable=coalesce((current_sample->>'sampleAdequate')::boolean,(current_sample->>'rateAvailable')::boolean,false) and coalesce((previous_sample->>'sampleAdequate')::boolean,(previous_sample->>'rateAvailable')::boolean,false)
   and current_sample->'contextKeys'=previous_sample->'contextKeys' and current_sample->'cohortIds'=previous_sample->'cohortIds';
  result=result||jsonb_build_array(jsonb_build_object('behavior',d.behavior_key,'label',d.label,'definitionId',d.id,'definitionVersion',d.version,'origin',d.origin,'sourceVersion',d.source_version,'current',current_sample,'previous',previous_sample,'comparable',comparable,
   'limitation','Verified detected opportunities, not exhaustive exposure. Small samples are descriptive. Periods are disjoint; call mix and cohort changes can confound differences.'));
 end loop;
 return result;
end $$;

create function public.coaching_canonical_call_profiles(p_org uuid,p_calls uuid[]) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare call uuid; key text; rows jsonb; result jsonb='[]'; sample jsonb;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_calls is null or cardinality(p_calls)>100 then raise exception 'Choose up to 100 conversations'; end if;
 if exists(select 1 from unnest(p_calls) id where not public.coaching_can_view_call(p_org,id)) then raise exception 'Conversation scope is not authorized' using errcode='42501'; end if;
 foreach call in array p_calls loop
  rows='[]';
  foreach key in array array['discovery','clarification','listening','premature','next-step'] loop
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
revoke all on function public.coaching_canonical_call_profiles(uuid,uuid[]) from public,anon;
grant execute on function public.coaching_canonical_call_profiles(uuid,uuid[]) to authenticated;

create function public.review_coaching_canonical(p_org uuid,p_event uuid,p_reason text,p_status text default 'open',p_dispute uuid default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.coaching_canonical_observations; result uuid;
begin
 select * into e from coaching_canonical_observations where id=p_event and organization_id=p_org;
 if not public.coaching_session_verified() or e.id is null or not public.coaching_can_view_call(p_org,e.call_id) then raise exception 'Source access required' using errcode='42501'; end if;
 if p_reason is null or length(trim(p_reason)) not between 8 and 4000 then raise exception 'Describe the source issue'; end if;
 if p_status='open' then
  insert into coaching_canonical_disputes(organization_id,event_id,opened_by,reason) values(p_org,p_event,auth.uid(),trim(p_reason)) returning id into result;
 elsif p_status in ('upheld','rejected') and (public.is_org_admin(p_org,auth.uid()) or public.coaching_can_manage_rep(p_org,e.rep_id)) then
  update coaching_canonical_disputes set status=p_status,resolution=trim(p_reason),resolved_by=auth.uid(),resolved_at=now() where id=p_dispute and event_id=p_event and organization_id=p_org and status='open' returning id into result;
 else raise exception 'Manager review required' using errcode='42501'; end if;
 if result is null then raise exception 'Review changed; reload before saving' using errcode='40001'; end if;
 return result;
end $$;
revoke all on function public.review_coaching_canonical(uuid,uuid,text,text,uuid) from public,anon;
grant execute on function public.review_coaching_canonical(uuid,uuid,text,text,uuid) to authenticated;
