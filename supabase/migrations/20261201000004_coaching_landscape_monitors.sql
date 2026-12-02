create function public.coaching_behavior_landscape(p_org uuid,p_since timestamptz,p_until timestamptz,p_rep uuid default null)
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
  comparable=coalesce((current_sample->>'rateAvailable')::boolean,false) and coalesce((previous_sample->>'rateAvailable')::boolean,false)
   and current_sample->'contextKeys'=previous_sample->'contextKeys' and current_sample->'cohortIds'=previous_sample->'cohortIds';
  result=result||jsonb_build_array(jsonb_build_object('behavior',d.behavior_key,'label',d.label,'definitionId',d.id,'definitionVersion',d.version,'current',current_sample,'previous',previous_sample,'comparable',comparable,
   'limitation','Selected extracted events, not exhaustive exposure. Periods are disjoint and use the same current authorized cohort. Cohort membership and call mix can confound any descriptive difference.'));
 end loop;
 return result;
end $$;
revoke all on function public.coaching_behavior_landscape(uuid,timestamptz,timestamptz,uuid) from public,anon;
grant execute on function public.coaching_behavior_landscape(uuid,timestamptz,timestamptz,uuid) to authenticated;

create table public.coaching_behavior_monitors(
 id uuid primary key,organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,definition_id uuid not null references coaching_behavior_definitions(id),
 participant_ids uuid[] not null,window_days integer not null check(window_days between 1 and 180),
 threshold numeric not null check(threshold between 0 and 1),enabled boolean not null default true,version integer not null default 1,
 last_state text not null default 'unknown' check(last_state in ('unknown','above','below')),last_checked_at timestamptz,last_crossed_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.coaching_behavior_monitors enable row level security;
create policy own_monitors on public.coaching_behavior_monitors for select to authenticated using(user_id=auth.uid() and public.coaching_session_verified() and public.is_org_member(organization_id,auth.uid()) and
 (public.can_manage_coaching_objective(organization_id,participant_ids) or (cardinality(participant_ids)=1 and exists(select 1 from reps where id=participant_ids[1] and user_id=auth.uid() and organization_id=coaching_behavior_monitors.organization_id))));
revoke all on public.coaching_behavior_monitors from public,anon,authenticated;
grant select on public.coaching_behavior_monitors to authenticated;
grant all on public.coaching_behavior_monitors to service_role;

create function public.save_coaching_monitor(p_org uuid,p_id uuid,p_version integer,p_input jsonb,p_key uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.coaching_behavior_monitors; participants uuid[]; own_rep uuid; saved jsonb;
begin
 saved=begin_coaching_write(p_org,p_key,'save-monitor',jsonb_build_object('id',p_id,'version',p_version,'input',p_input));
 select * into m from coaching_behavior_monitors where id=p_id for update;
 if m.id is not null then
  if m.organization_id<>p_org or m.user_id<>auth.uid() then raise exception 'Monitor scope is not authorized' using errcode='42501'; end if;
  participants=m.participant_ids;
 else
  select array_agg(distinct value::uuid) into participants from jsonb_array_elements_text(p_input->'participantIds');
 end if;
 select id into own_rep from reps where organization_id=p_org and user_id=auth.uid();
 if participants is null or cardinality(participants) not between 1 and 100 or not(can_manage_coaching_objective(p_org,participants) or (own_rep is not null and participants=array[own_rep])) then raise exception 'Monitor participant scope is not authorized' using errcode='42501'; end if;
 if saved is not null then return to_jsonb(m); end if;
 if m.id is null then
  if p_version is distinct from 0 then raise exception 'Monitor changed' using errcode='40001'; end if;
  if not exists(select 1 from coaching_behavior_definitions where id=(p_input->>'definitionId')::uuid and organization_id=p_org) then raise exception 'An approved behavior definition is required'; end if;
  if coalesce((p_input->>'reviewed')::boolean,false) is not true then raise exception 'Review the monitor before confirming'; end if;
  insert into coaching_behavior_monitors(id,organization_id,user_id,definition_id,participant_ids,window_days,threshold)
  values(p_id,p_org,auth.uid(),(p_input->>'definitionId')::uuid,participants,(p_input->>'windowDays')::integer,(p_input->>'threshold')::numeric) returning * into m;
 else
  if m.version is distinct from p_version then raise exception 'Monitor changed; reload before saving' using errcode='40001'; end if;
  update coaching_behavior_monitors set enabled=(p_input->>'enabled')::boolean,version=version+1 where id=p_id returning * into m;
 end if;
 return finish_coaching_write(p_org,p_key,to_jsonb(m));
end $$;
revoke all on function public.save_coaching_monitor(uuid,uuid,integer,jsonb,uuid) from public,anon;
grant execute on function public.save_coaching_monitor(uuid,uuid,integer,jsonb,uuid) to authenticated;

-- Called by the existing authenticated scheduler, never by an untrusted client.
-- A row lock and the state update make threshold-crossing notification insertion atomic.
create function public.evaluate_coaching_monitors() returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.coaching_behavior_monitors; sample jsonb; new_state text; sent integer=0; inserted integer; authorized boolean;
begin
 for m in select * from coaching_behavior_monitors where enabled order by coalesce(last_checked_at,created_at),id limit 100 for update skip locked loop
  select public.is_org_member(m.organization_id,m.user_id) and not exists(select 1 from unnest(m.participant_ids) r where not exists(
   select 1 from reps p where p.id=r and p.organization_id=m.organization_id and (p.user_id=m.user_id or exists(select 1 from organization_members om where om.organization_id=m.organization_id and om.user_id=m.user_id and om.role::text in ('owner','admin')) or
   exists(select 1 from organization_members om where om.organization_id=m.organization_id and om.user_id=m.user_id and om.role::text='manager' and ((p.created_by=m.user_id and not exists(select 1 from coaching_teams t where t.organization_id=m.organization_id and t.manager_id is not null and p.id=any(t.rep_ids))) or exists(select 1 from coaching_teams t where t.organization_id=m.organization_id and t.manager_id=m.user_id and p.id=any(t.rep_ids))))))) into authorized;
  if not authorized then update coaching_behavior_monitors set enabled=false,last_checked_at=now() where id=m.id; continue; end if;
  sample=measure_coaching_behavior(m.definition_id,m.participant_ids,now()-m.window_days*interval '1 day',now());
  if coalesce((sample->>'rateAvailable')::boolean,false) then
   new_state=case when (sample->>'observed')::numeric/(sample->>'eligible')::numeric<m.threshold then 'below' else 'above' end;
   if new_state='below' and m.last_state<>'below' then
    insert into notifications(user_id,organization_id,type,message) values(m.user_id,m.organization_id,'coaching_monitor',
     'A monitored selected-event sample crossed below your watch level. Review its current evidence and limitations in Intelligence.');
    get diagnostics inserted=row_count;sent=sent+inserted;
   end if;
   update coaching_behavior_monitors set last_state=new_state,last_crossed_at=case when new_state<>m.last_state then now() else last_crossed_at end,last_checked_at=now() where id=m.id;
  else update coaching_behavior_monitors set last_checked_at=now() where id=m.id;
  end if;
 end loop;
 return sent;
end $$;
revoke all on function public.evaluate_coaching_monitors() from public,anon,authenticated;
grant execute on function public.evaluate_coaching_monitors() to service_role;
create trigger monitor_audit after insert or update of enabled,threshold,definition_id on public.coaching_behavior_monitors for each row execute function public.audit_coaching_change();

create or replace function public.coaching_action_status(p_org uuid,p_key uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r public.coaching_action_receipts; projected jsonb; m public.coaching_behavior_monitors; own_rep uuid;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 select * into r from coaching_action_receipts where organization_id=p_org and user_id=auth.uid() and idempotency_key=p_key;
 if r.idempotency_key is null then return null; end if;
 if r.kind in ('save-objective','acknowledge-objective') then
  projected=coaching_objective_projection((r.result->>'id')::uuid);
 elsif r.kind='save-monitor' then
  select * into m from coaching_behavior_monitors where id=(r.result->>'id')::uuid and organization_id=p_org and user_id=auth.uid();
  select id into own_rep from reps where organization_id=p_org and user_id=auth.uid();
  if m.id is not null and (can_manage_coaching_objective(p_org,m.participant_ids) or (own_rep is not null and m.participant_ids=array[own_rep])) then projected=to_jsonb(m); end if;
 else raise exception 'Action status is unavailable'; end if;
 if projected is null then raise exception 'Action scope is no longer authorized' using errcode='42501'; end if;
 return jsonb_build_object('status',r.status,'result',projected);
end $$;
