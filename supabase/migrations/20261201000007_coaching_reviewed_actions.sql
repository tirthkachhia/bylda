create table public.coaching_action_previews(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,kind text not null check(kind in ('assign-objective','monitor')),
 object_id uuid not null default gen_random_uuid(),idempotency_key uuid not null default gen_random_uuid(),payload jsonb not null,
 summary text not null,status text not null default 'review' check(status in ('review','success')),version integer not null default 1,
 created_at timestamptz not null default now(),unique(organization_id,user_id,idempotency_key)
);
alter table public.coaching_action_previews enable row level security;
revoke all on public.coaching_action_previews from public,anon,authenticated;
grant all on public.coaching_action_previews to service_role;
create function public.coaching_action_preview_projection(p_id uuid,p_key uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare a public.coaching_action_previews; participants uuid[]; permitted jsonb;
begin
 select * into a from coaching_action_previews where id=p_id and idempotency_key=p_key and user_id=auth.uid();
 if a.id is null then raise exception 'Action is unavailable' using errcode='42501'; end if;
 select array_agg(value::uuid) into participants from jsonb_array_elements_text(a.payload->'participantIds');
 permitted=preview_coaching_objective(a.organization_id,(a.payload->>'definitionId')::uuid,participants);
 return jsonb_build_object('id',a.id,'kind',a.kind,'status',a.status,'idempotencyKey',a.idempotency_key,'summary',a.summary,'version',a.version);
end $$;
revoke all on function public.coaching_action_preview_projection(uuid,uuid) from public,anon,authenticated;

create function public.prepare_coaching_action(p_org uuid,p_kind text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.coaching_behavior_definitions; participants uuid[]; baseline jsonb; a public.coaching_action_previews; payload jsonb; names text; target integer; until_at timestamptz;
begin
 if p_kind not in ('assign-objective','monitor') then raise exception 'Unsupported reviewed action'; end if;
 select * into d from coaching_behavior_definitions where id=(p_input->>'definitionId')::uuid and organization_id=p_org;
 if d.id is null then raise exception 'An approved behavior definition is required'; end if;
 select array_agg(distinct value::uuid) into participants from jsonb_array_elements_text(p_input->'participantIds');
 baseline=preview_coaching_objective(p_org,d.id,participants);
 select string_agg(name,', ' order by id) into names from reps where id=any(participants) and organization_id=p_org;
 if p_kind='assign-objective' then
  target=greatest(d.minimum_events,coalesce((p_input->>'targetEligible')::integer,20));
  if target>10000 then raise exception 'Unsupported eligible sample'; end if;
  until_at=now()+interval '42 days';
  payload=jsonb_build_object('definitionId',d.id,'title',d.label,'participantIds',participants,'targetEligible',target,'observationEnd',until_at,
   'status',case when can_manage_coaching_objective(p_org,participants) then 'assigned' else 'draft' end,'baselineEventIds',baseline->'eventIds','reviewed',true);
  insert into coaching_action_previews(organization_id,user_id,kind,payload,summary) values(p_org,auth.uid(),p_kind,payload,
   format('%s: %s · %s · definition v%s · frozen baseline %s/%s selected events · target %s events · window ends %s UTC. No control group.',case when payload->>'status'='assigned' then 'Assign objective' else 'Save personal objective draft' end,d.label,names,d.version,baseline->>'observed',baseline->>'eligible',target,to_char(until_at at time zone 'UTC','YYYY-MM-DD HH24:MI'))) returning * into a;
 else
  payload=jsonb_build_object('definitionId',d.id,'participantIds',participants,'windowDays',30,'threshold',0.5,'reviewed',true);
  insert into coaching_action_previews(organization_id,user_id,kind,payload,summary) values(p_org,auth.uid(),p_kind,payload,
   format('Create monitor: %s · %s · definition v%s · 30-day selected-event sample · watch below 50%% strengths. Minimum %s events across %s calls. This is not exhaustive exposure.',d.label,names,d.version,d.minimum_events,d.minimum_calls)) returning * into a;
 end if;
 return coaching_action_preview_projection(a.id,a.idempotency_key);
end $$;
revoke all on function public.prepare_coaching_action(uuid,text,jsonb) from public,anon;
grant execute on function public.prepare_coaching_action(uuid,text,jsonb) to authenticated;

create function public.execute_coaching_action(p_org uuid,p_id uuid,p_version integer,p_key uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.coaching_action_previews; authorized jsonb; result jsonb;
begin
 select * into a from coaching_action_previews where id=p_id and organization_id=p_org and user_id=auth.uid() and idempotency_key=p_key for update;
 if a.id is null then raise exception 'Action is unavailable' using errcode='42501'; end if;
 authorized=coaching_action_preview_projection(a.id,a.idempotency_key);
 if a.status='success' then return authorized; end if;
 if a.version is distinct from p_version then raise exception 'Action changed; review its current version' using errcode='40001'; end if;
 if a.status<>'review' then raise exception 'Review the action before confirming'; end if;
 if a.kind='assign-objective' then result=save_coaching_objective(p_org,a.object_id,0,a.payload,p_key);
 elsif a.kind='monitor' then result=save_coaching_monitor(p_org,a.object_id,0,a.payload,p_key);
 end if;
 update coaching_action_previews set status='success',version=version+1 where id=a.id;
 return coaching_action_preview_projection(a.id,a.idempotency_key);
end $$;
revoke all on function public.execute_coaching_action(uuid,uuid,integer,uuid) from public,anon;
grant execute on function public.execute_coaching_action(uuid,uuid,integer,uuid) to authenticated;
create function public.check_coaching_action(p_org uuid,p_id uuid,p_key uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from coaching_action_previews where id=p_id and organization_id=p_org and user_id=auth.uid()) then raise exception 'Action is unavailable' using errcode='42501'; end if;
 return coaching_action_preview_projection(p_id,p_key);
end $$;
revoke all on function public.check_coaching_action(uuid,uuid,uuid) from public,anon;
grant execute on function public.check_coaching_action(uuid,uuid,uuid) to authenticated;
create trigger action_previews_audit after insert or update on public.coaching_action_previews for each row execute function public.audit_coaching_change();
alter table public.coaching_ask_history add column action_id uuid references public.coaching_action_previews(id) on delete set null,
 add column action_key uuid,add column snapshot jsonb;
