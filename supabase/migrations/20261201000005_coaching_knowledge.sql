create table public.coaching_knowledge_objects(
 id uuid primary key,organization_id uuid not null references public.organizations(id) on delete cascade,
 author_id uuid not null references auth.users(id) on delete cascade,
 visibility text not null check(visibility in ('personal','organization')),
 current_version integer not null,published_version integer,status text not null,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.coaching_knowledge_versions(
 object_id uuid not null references coaching_knowledge_objects(id) on delete cascade,
 organization_id uuid not null references public.organizations(id) on delete cascade,
 version integer not null,status text not null check(status in ('draft','submitted','changes_requested','rejected','reviewed')),
 title text not null check(length(trim(title)) between 1 and 300),guidance text not null check(length(trim(guidance)) between 1 and 12000),
 evidence_ids uuid[] not null default '{}',change_note text not null default '' check(length(change_note)<=4000),actor_id uuid not null references auth.users(id),
 created_at timestamptz not null default now(),primary key(object_id,version)
);
alter table public.coaching_knowledge_objects enable row level security;
alter table public.coaching_knowledge_versions enable row level security;
revoke all on public.coaching_knowledge_objects,public.coaching_knowledge_versions from public,anon,authenticated;
grant all on public.coaching_knowledge_objects,public.coaching_knowledge_versions to service_role;

create function public.coaching_can_read_knowledge_version(p_id uuid,p_version integer) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select public.coaching_session_verified() and exists(select 1 from coaching_knowledge_objects o join coaching_knowledge_versions v on v.object_id=o.id and v.version=p_version
 where o.id=p_id and public.is_org_member(o.organization_id,auth.uid()) and (
  o.author_id=auth.uid() or (o.visibility='organization' and v.status='reviewed') or
  (o.visibility='organization' and o.status='submitted' and v.version=o.current_version and public.coaching_is_manager(o.organization_id)))
  and not exists(select 1 from unnest(v.evidence_ids) eid where not exists(select 1 from coaching_behavior_events e where e.id=eid and e.organization_id=o.organization_id and public.coaching_can_view_call(e.organization_id,e.call_id))))
$$;
revoke all on function public.coaching_can_read_knowledge_version(uuid,integer) from public,anon,authenticated;
create function public.coaching_knowledge_projection(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare o public.coaching_knowledge_objects; v public.coaching_knowledge_versions; desired integer; history jsonb;
begin
 select * into o from coaching_knowledge_objects where id=p_id;
 if o.id is null then return null; end if;
 desired=case when o.author_id=auth.uid() or (o.status='submitted' and public.coaching_is_manager(o.organization_id)) then o.current_version else o.published_version end;
 if desired is null or not coaching_can_read_knowledge_version(o.id,desired) then return null; end if;
 select * into v from coaching_knowledge_versions where object_id=o.id and version=desired;
 select coalesce(jsonb_agg(jsonb_build_object('version',k.version,'title',k.title,'guidance',k.guidance,'status',k.status,'changeNote',k.change_note,'createdAt',k.created_at) order by k.version desc),'[]') into history
  from coaching_knowledge_versions k where k.object_id=o.id and coaching_can_read_knowledge_version(o.id,k.version);
 return jsonb_build_object('id',o.id,'title',v.title,'guidance',v.guidance,'version',v.version,'currentVersion',desired,'status',v.status,'visibility',o.visibility,'evidenceIds',v.evidence_ids,'history',history,
  'limitations',case when exists(select 1 from coaching_behavior_disputes d where d.event_id=any(v.evidence_ids) and d.status<>'upheld') then jsonb_build_array('A cited interpretation is under review or corrected. Recheck the original source before using this guidance.') else '[]'::jsonb end,
  'maturity',case when v.status='reviewed' then 'reviewed' else 'candidate' end,'canEdit',o.author_id=auth.uid(),'canReview',o.visibility='organization' and o.status='submitted' and public.coaching_is_manager(o.organization_id) and (o.author_id<>auth.uid() or public.is_org_admin(o.organization_id,auth.uid())));
end $$;
revoke all on function public.coaching_knowledge_projection(uuid) from public,anon,authenticated;
create function public.list_coaching_knowledge(p_org uuid,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_offset<0 or p_offset>100000 then raise exception 'Invalid knowledge page'; end if;
 select coalesce(jsonb_agg(x.value order by x.updated_at desc,x.id),'[]') into result from (
  select o.id,o.updated_at,coaching_knowledge_projection(o.id) value from coaching_knowledge_objects o
   where o.organization_id=p_org and coaching_knowledge_projection(o.id) is not null order by o.updated_at desc,o.id offset p_offset limit 50) x;
 return result;
end $$;
revoke all on function public.list_coaching_knowledge(uuid,integer) from public,anon;
grant execute on function public.list_coaching_knowledge(uuid,integer) to authenticated;

create function public.save_coaching_knowledge(p_org uuid,p_id uuid,p_version integer,p_intent text,p_input jsonb,p_key uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.coaching_knowledge_objects; v public.coaching_knowledge_versions; evidence uuid[]; next_status text; new_visibility text; saved jsonb; actor_owns boolean;
begin
 saved=begin_coaching_write(p_org,p_key,'save-knowledge',jsonb_build_object('id',p_id,'version',p_version,'intent',p_intent,'input',p_input));
 if saved is not null then
  saved=coaching_knowledge_projection(p_id);if saved is null then raise exception 'Knowledge scope is no longer authorized' using errcode='42501'; end if;return saved;
 end if;
 select * into o from coaching_knowledge_objects where id=p_id for update;
 if o.id is null then
  if p_version is distinct from 0 or p_intent<>'save' then raise exception 'Create a draft before requesting review'; end if;
  insert into coaching_knowledge_objects(id,organization_id,author_id,visibility,current_version,status) values(p_id,p_org,auth.uid(),coalesce(p_input->>'visibility','personal'),1,'draft') returning * into o;
 else
  if o.organization_id<>p_org or coaching_knowledge_projection(p_id) is null then raise exception 'Knowledge access required' using errcode='42501'; end if;
  if o.current_version is distinct from p_version then raise exception 'Knowledge changed; reload before saving' using errcode='40001'; end if;
  select * into v from coaching_knowledge_versions where object_id=o.id and version=o.current_version;
  o.current_version=o.current_version+1;
 end if;
 actor_owns=o.author_id=auth.uid();
 if p_intent='save' then
  if not actor_owns then raise exception 'Only the author can edit this candidate' using errcode='42501'; end if;
  if o.status='submitted' then raise exception 'This candidate is in review'; end if;
  next_status='draft';v.title=trim(p_input->>'title');v.guidance=trim(p_input->>'guidance');
  select coalesce(array_agg(distinct value::uuid),'{}'::uuid[]) into evidence from jsonb_array_elements_text(coalesce(p_input->'evidenceIds','[]'));
  new_visibility=coalesce(p_input->>'visibility',o.visibility);
 elsif p_intent='submit' then
  if not actor_owns or o.status not in ('draft','changes_requested','rejected') then raise exception 'Only an editable author draft can be submitted'; end if;
  next_status='submitted';evidence=v.evidence_ids;new_visibility='organization';
 elsif p_intent in ('approve','request_changes','reject') then
  if o.status<>'submitted' or not public.coaching_is_manager(p_org) or (actor_owns and not public.is_org_admin(p_org,auth.uid())) then raise exception 'An authorized reviewer is required' using errcode='42501'; end if;
  next_status=case p_intent when 'approve' then 'reviewed' when 'request_changes' then 'changes_requested' else 'rejected' end;
  evidence=v.evidence_ids;new_visibility=o.visibility;
  if p_intent='approve' and exists(select 1 from coaching_behavior_disputes d where d.event_id=any(evidence) and d.status<>'upheld') then raise exception 'Source interpretation needs dispute review before publication'; end if;
  if nullif(trim(p_input->>'changeNote'),'') is null then raise exception 'Record a review explanation'; end if;
 else raise exception 'Unsupported knowledge action'; end if;
 if exists(select 1 from unnest(evidence) eid where not exists(select 1 from coaching_behavior_events e where e.id=eid and e.organization_id=p_org and public.coaching_can_view_call(p_org,e.call_id))) then
  raise exception 'One or more evidence sources are outside your scope' using errcode='42501'; end if;
 insert into coaching_knowledge_versions(object_id,organization_id,version,status,title,guidance,evidence_ids,change_note,actor_id)
 values(o.id,p_org,o.current_version,next_status,v.title,v.guidance,evidence,coalesce(p_input->>'changeNote',''),auth.uid());
 update coaching_knowledge_objects set visibility=new_visibility,status=next_status,current_version=o.current_version,published_version=case when next_status='reviewed' then o.current_version else published_version end,updated_at=clock_timestamp() where id=o.id;
 return finish_coaching_write(p_org,p_key,coaching_knowledge_projection(o.id));
end $$;

create function public.protect_coaching_definition_version() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin raise exception 'Published definition and knowledge revisions are immutable; append a new version'; end $$;
create trigger immutable_behavior_definition before update on public.coaching_behavior_definitions for each row execute function public.protect_coaching_definition_version();
create trigger immutable_knowledge_revision before update on public.coaching_knowledge_versions for each row execute function public.protect_coaching_definition_version();
revoke all on function public.save_coaching_knowledge(uuid,uuid,integer,text,jsonb,uuid) from public,anon;
grant execute on function public.save_coaching_knowledge(uuid,uuid,integer,text,jsonb,uuid) to authenticated;
create trigger knowledge_audit after insert or update on public.coaching_knowledge_objects for each row execute function public.audit_coaching_change();

create or replace function public.coaching_action_status(p_org uuid,p_key uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r public.coaching_action_receipts; projected jsonb; m public.coaching_behavior_monitors; own_rep uuid;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 select * into r from coaching_action_receipts where organization_id=p_org and user_id=auth.uid() and idempotency_key=p_key;
 if r.idempotency_key is null then return null; end if;
 if r.kind in ('save-objective','acknowledge-objective') then projected=coaching_objective_projection((r.result->>'id')::uuid);
 elsif r.kind='save-knowledge' then projected=coaching_knowledge_projection((r.result->>'id')::uuid);
 elsif r.kind='save-monitor' then
  select * into m from coaching_behavior_monitors where id=(r.result->>'id')::uuid and organization_id=p_org and user_id=auth.uid();
  select id into own_rep from reps where organization_id=p_org and user_id=auth.uid();
  if m.id is not null and (can_manage_coaching_objective(p_org,m.participant_ids) or (own_rep is not null and m.participant_ids=array[own_rep])) then projected=to_jsonb(m); end if;
 else raise exception 'Action status is unavailable'; end if;
 if projected is null then raise exception 'Action scope is no longer authorized' using errcode='42501'; end if;
 return jsonb_build_object('status',r.status,'result',projected);
end $$;
