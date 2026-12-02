-- A compilation pins immutable representative report IDs. It never reconstructs
-- a historical publication from whichever reports happen to be latest at read time.
create table public.coaching_team_publications(
 id uuid primary key,organization_id uuid not null references public.organizations(id) on delete cascade,
 team_id uuid not null,title text not null,period_start date not null,period_end date not null,
 version integer not null,participant_ids uuid[] not null,roster jsonb not null,source_report_ids uuid[] not null,
 missing_rep_ids uuid[] not null,call_ids uuid[] not null,aligned_windows boolean not null,behavior_snapshot jsonb,
 supersedes_id uuid references public.coaching_team_publications(id) on delete set null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now()
);
alter table public.coaching_team_publications enable row level security;
revoke all on public.coaching_team_publications from public,anon,authenticated;
grant all on public.coaching_team_publications to service_role;
create function public.can_read_coaching_team_publication(p_id uuid) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from coaching_team_publications t where t.id=p_id and can_manage_coaching_objective(t.organization_id,t.participant_ids)
  and not exists(select 1 from unnest(t.call_ids) c where not public.coaching_can_view_call(t.organization_id,c)))
$$;
revoke all on function public.can_read_coaching_team_publication(uuid) from public,anon,authenticated;
create function public.coaching_team_publication(p_org uuid,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare t public.coaching_team_publications; reports jsonb;
begin
 select * into t from coaching_team_publications where id=p_id and organization_id=p_org;
 if t.id is null or not can_read_coaching_team_publication(t.id) then return null; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'rep_id',r.rep_id,'period_start',r.period_start,'period_end',r.period_end,'report',r.report,'call_count',r.call_count,'created_at',r.created_at,'completed_at',r.completed_at,
  'publication_version',r.publication_version,'publication_cadence',r.publication_cadence,'time_zone',r.time_zone,'window_start',r.window_start,'window_end',r.window_end,'status',r.status) order by r.rep_id),'[]') into reports
  from coaching_reports r where r.id=any(t.source_report_ids) and r.organization_id=p_org and r.status='completed';
 if jsonb_array_length(reports)<>cardinality(t.source_report_ids) then return jsonb_build_object('id',t.id,'title',t.title,'available',false); end if;
 return jsonb_build_object('id',t.id,'title',t.title,'version',t.version,'periodStart',t.period_start,'periodEnd',t.period_end,'roster',t.roster,'missingRepIds',t.missing_rep_ids,
  'callCount',cardinality(t.call_ids),'alignedWindows',t.aligned_windows,'behaviorSnapshot',t.behavior_snapshot,'reports',reports,'createdAt',t.created_at,'available',true,
  'limitation','Roster is frozen at publication time; past team membership is not inferred. Missing reports and differing source windows limit team comparisons. The compilation is observational, not causal.');
end $$;
revoke all on function public.coaching_team_publication(uuid,uuid) from public,anon;
grant execute on function public.coaching_team_publication(uuid,uuid) to authenticated;
create function public.list_coaching_team_publications(p_org uuid,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_offset<0 or p_offset>100000 then raise exception 'Invalid publication page'; end if;
 select coalesce(jsonb_agg(x.value order by x.created_at desc,x.id),'[]') into result from (
  select t.id,t.created_at,jsonb_build_object('id',t.id,'title',t.title,'version',t.version,'periodStart',t.period_start,'periodEnd',t.period_end,'createdAt',t.created_at) value
  from coaching_team_publications t where t.organization_id=p_org and can_read_coaching_team_publication(t.id) order by t.created_at desc,t.id offset p_offset limit 50) x;
 return result;
end $$;
revoke all on function public.list_coaching_team_publications(uuid,integer) from public,anon;
grant execute on function public.list_coaching_team_publications(uuid,integer) to authenticated;
create function public.publish_coaching_team_report(p_org uuid,p_id uuid,p_team uuid,p_start date,p_end date,p_reviewed boolean,p_key uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare team public.coaching_teams; source_ids uuid[]; missing uuid[]; calls uuid[]; roster jsonb; aligned boolean; start_at timestamptz; end_at timestamptz; next_version integer; previous uuid; saved jsonb; d public.coaching_behavior_definitions; behavior jsonb='[]';
begin
 saved=begin_coaching_write(p_org,p_key,'publish-team-report',jsonb_build_object('id',p_id,'team',p_team,'start',p_start,'end',p_end,'reviewed',p_reviewed));
 if saved is not null then return coaching_team_publication(p_org,p_id); end if;
 select * into team from coaching_teams where id=p_team and organization_id=p_org for update;
 if team.id is null or not (public.is_org_admin(p_org,auth.uid()) or (public.coaching_is_manager(p_org) and team.manager_id=auth.uid())) or not can_manage_coaching_objective(p_org,team.rep_ids) then raise exception 'Authorized team manager required' using errcode='42501'; end if;
 if not coalesce(p_reviewed,false) or p_start is null or p_end is null or p_end<=p_start or p_end-p_start>180 then raise exception 'Review a valid reporting period of up to 180 days'; end if;
 select array_agg(r.id order by r.rep_id) into source_ids from(select distinct on(rep_id) id,rep_id from coaching_reports where organization_id=p_org and rep_id=any(team.rep_ids) and period_start=p_start and period_end=p_end and status='completed' and report is not null order by rep_id,created_at desc,id desc) r;
 if source_ids is null then raise exception 'No completed representative reports cover this period'; end if;
 select coalesce(array_agg(r.id order by r.id),'{}'::uuid[]) into missing from reps r where r.id=any(team.rep_ids) and r.organization_id=p_org and not exists(select 1 from coaching_reports s where s.id=any(source_ids) and s.rep_id=r.id);
 select coalesce(array_agg(distinct cid),'{}'::uuid[]) into calls from coaching_reports r cross join lateral unnest(r.call_ids) cid where r.id=any(source_ids);
 if exists(select 1 from unnest(calls) cid where not public.coaching_can_view_call(p_org,cid)) then raise exception 'Publication source scope is unavailable' using errcode='42501'; end if;
 select jsonb_agg(jsonb_build_object('id',id,'name',name) order by id) into roster from reps where id=any(team.rep_ids) and organization_id=p_org;
 select count(distinct (window_start,window_end))=1 and bool_and(window_start is not null and window_end is not null),min(window_start),min(window_end) into aligned,start_at,end_at from coaching_reports where id=any(source_ids);
 if aligned and cardinality(missing)=0 then
  for d in select distinct on(behavior_key) * from coaching_behavior_definitions where organization_id=p_org order by behavior_key,version desc loop
   behavior=behavior||jsonb_build_array(jsonb_build_object('behavior',d.behavior_key,'label',d.label,'definitionId',d.id,'definitionVersion',d.version,'measurement',measure_coaching_behavior(d.id,team.rep_ids,start_at,end_at)));
  end loop;
 end if;
 select coalesce(max(version),0)+1 into next_version from coaching_team_publications where organization_id=p_org and team_id=p_team and period_start=p_start and period_end=p_end;
 select id into previous from coaching_team_publications where organization_id=p_org and team_id=p_team and period_start=p_start and period_end=p_end order by version desc limit 1;
 insert into coaching_team_publications(id,organization_id,team_id,title,period_start,period_end,version,participant_ids,roster,source_report_ids,missing_rep_ids,call_ids,aligned_windows,behavior_snapshot,supersedes_id,created_by)
 values(p_id,p_org,p_team,team.name||' · saved team publication',p_start,p_end,next_version,team.rep_ids,roster,source_ids,missing,calls,aligned,behavior,previous,auth.uid());
 return finish_coaching_write(p_org,p_key,coaching_team_publication(p_org,p_id));
end $$;
revoke all on function public.publish_coaching_team_report(uuid,uuid,uuid,date,date,boolean,uuid) from public,anon;
grant execute on function public.publish_coaching_team_report(uuid,uuid,uuid,date,date,boolean,uuid) to authenticated;
create trigger team_publication_audit after insert on public.coaching_team_publications for each row execute function public.audit_coaching_change();
create function public.protect_coaching_team_publication() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if (to_jsonb(new)-'supersedes_id') is distinct from (to_jsonb(old)-'supersedes_id') then raise exception 'Team publications are immutable; save a new publication'; end if;
 return new;
end $$;
create trigger immutable_team_publication before update on public.coaching_team_publications for each row execute function public.protect_coaching_team_publication();

create or replace function public.coaching_action_status(p_org uuid,p_key uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r public.coaching_action_receipts; projected jsonb; m public.coaching_behavior_monitors; own_rep uuid;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 select * into r from coaching_action_receipts where organization_id=p_org and user_id=auth.uid() and idempotency_key=p_key;
 if r.idempotency_key is null then return null; end if;
 if r.kind in ('save-objective','acknowledge-objective') then projected=coaching_objective_projection((r.result->>'id')::uuid);
 elsif r.kind='save-knowledge' then projected=coaching_knowledge_projection((r.result->>'id')::uuid);
 elsif r.kind='publish-team-report' then projected=coaching_team_publication(p_org,(r.result->>'id')::uuid);
 elsif r.kind='save-monitor' then
  select * into m from coaching_behavior_monitors where id=(r.result->>'id')::uuid and organization_id=p_org and user_id=auth.uid();
  select id into own_rep from reps where organization_id=p_org and user_id=auth.uid();
  if m.id is not null and (can_manage_coaching_objective(p_org,m.participant_ids) or (own_rep is not null and m.participant_ids=array[own_rep])) then projected=to_jsonb(m); end if;
 else raise exception 'Action status is unavailable'; end if;
 if projected is null then raise exception 'Action scope is no longer authorized' using errcode='42501'; end if;
 return jsonb_build_object('status',r.status,'result',projected);
end $$;
