-- Keep source boundaries and publication identity separate from cadence inference.
alter table public.coaching_reports
 add column publication_version integer not null default 1 check(publication_version>0),
 add column publication_cadence text check(publication_cadence in ('daily','weekly','monthly','custom')),
 add column supersedes_report_id uuid references public.coaching_reports(id) on delete set null,
 add column source_window_days integer check(source_window_days between 1 and 365),
 add column time_zone text not null default 'UTC',
 add column window_start timestamptz,
 add column window_end timestamptz;
create or replace function public.protect_coaching_publication() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from pg_timezone_names where name=new.time_zone) then raise exception 'Invalid reporting time zone'; end if;
 if new.window_start is not null and (new.window_end is null or new.window_end<=new.window_start) then raise exception 'Invalid source reporting window'; end if;
 if tg_op='UPDATE' and old.status='completed' and (
  new.status is distinct from old.status or new.report is distinct from old.report or new.input is distinct from old.input
  or new.call_ids is distinct from old.call_ids or new.call_count is distinct from old.call_count
  or new.organization_id is distinct from old.organization_id or new.rep_id is distinct from old.rep_id
  or new.period_start is distinct from old.period_start or new.period_end is distinct from old.period_end
  or new.publication_version is distinct from old.publication_version or new.publication_cadence is distinct from old.publication_cadence
  or new.time_zone is distinct from old.time_zone or new.window_start is distinct from old.window_start or new.window_end is distinct from old.window_end
  or new.source_window_days is distinct from old.source_window_days
  or new.completed_at is distinct from old.completed_at or new.created_at is distinct from old.created_at
 ) then raise exception 'Completed publications are immutable; generate a new publication'; end if;
 return new;
end $$;
create trigger protect_publication before insert or update on public.coaching_reports for each row execute function public.protect_coaching_publication();
create function public.assign_coaching_publication_identity() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 perform 1 from organizations where id=new.organization_id for update;
 select coalesce(max(publication_version),0)+1 into new.publication_version from coaching_reports where organization_id=new.organization_id and rep_id=new.rep_id and period_start=new.period_start and period_end=new.period_end;
 select id into new.supersedes_report_id from coaching_reports where organization_id=new.organization_id and rep_id=new.rep_id and period_start=new.period_start and period_end=new.period_end and status='completed' order by publication_version desc,created_at desc,id desc limit 1;
 return new;
end $$;
create trigger assign_publication_identity before insert on public.coaching_reports for each row execute function public.assign_coaching_publication_identity();

alter table public.coaching_report_schedules
 add column time_zone text not null default 'UTC',
 add column version integer not null default 1 check(version>0);
create or replace function public.save_coaching_report_schedule(
 p_org uuid,p_rep uuid,p_days integer,p_cadence text,p_time_zone text,p_first_local text default null,
 p_id uuid default null,p_version integer default 0,p_enabled boolean default true
) returns public.coaching_report_schedules language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.coaching_report_schedules; local_time timestamp; first_run timestamptz;
begin
 if not public.coaching_session_verified() or not public.coaching_can_manage_rep(p_org,p_rep)
  or not exists(select 1 from reps where id=p_rep and organization_id=p_org) then
  raise exception 'Authorized manager access required' using errcode='42501'; end if;
 if p_days is null or p_days not between 1 and 365 or p_cadence not in ('daily','weekly')
  or not exists(select 1 from pg_timezone_names where name=p_time_zone) then
  raise exception 'Choose a valid cadence, window and IANA time zone' using errcode='22023'; end if;
 if p_id is not null then
  select * into s from coaching_report_schedules where id=p_id and organization_id=p_org for update;
  if (s.id is null and p_version is distinct from 0) or (s.id is not null and not public.coaching_can_manage_rep(p_org,s.rep_id)) then raise exception 'Schedule unavailable' using errcode='42501'; end if;
  if s.id is not null and p_version=0 and s.created_by=auth.uid() and s.rep_id=p_rep and s.days=p_days and s.cadence=p_cadence and s.time_zone=p_time_zone and s.enabled=p_enabled and (nullif(p_first_local,'') is null or (p_first_local::timestamp at time zone p_time_zone)=s.next_run_at) then return s; end if;
  if s.id is not null and s.version is distinct from p_version then raise exception 'Schedule changed; reload before saving' using errcode='40001'; end if;
  if s.lease_expires_at>now() then raise exception 'Schedule is running; retry after it finishes' using errcode='55000'; end if;
 end if;
 if nullif(p_first_local,'') is not null then
  if p_first_local !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' then raise exception 'Choose a local date and time' using errcode='22023'; end if;
  local_time=p_first_local::timestamp;
  first_run=local_time at time zone p_time_zone;
  -- Reject nonexistent local times rather than silently shifting a user's choice.
  if first_run at time zone p_time_zone<>local_time then raise exception 'This local time does not exist in the selected time zone'; end if;
 elsif s.id is not null then first_run=s.next_run_at;
 else
  local_time=now() at time zone p_time_zone;
  if p_cadence='weekly' then
   local_time=date_trunc('week',local_time)+interval '8 hours';
   if local_time<=now() at time zone p_time_zone then local_time=local_time+interval '7 days'; end if;
  else
   local_time=date_trunc('day',local_time)+interval '8 hours';
   if local_time<=now() at time zone p_time_zone then local_time=local_time+interval '1 day'; end if;
  end if;
  first_run=local_time at time zone p_time_zone;
 end if;
 if first_run<=now() and p_enabled then raise exception 'Choose a future first-run time'; end if;
 if s.id is null then
  if p_version is distinct from 0 then raise exception 'New schedules require version zero' using errcode='40001'; end if;
  insert into coaching_report_schedules(id,organization_id,rep_id,created_by,days,cadence,time_zone,next_run_at,enabled)
  values(coalesce(p_id,gen_random_uuid()),p_org,p_rep,auth.uid(),p_days,p_cadence,p_time_zone,first_run,p_enabled) returning * into s;
 else
  update coaching_report_schedules set rep_id=p_rep,days=p_days,cadence=p_cadence,time_zone=p_time_zone,
   next_run_at=first_run,enabled=p_enabled,version=version+1,lease_token=null,lease_expires_at=null
  where id=p_id returning * into s;
 end if;
 return s;
end $$;
revoke all on function public.save_coaching_report_schedule(uuid,uuid,integer,text,text,text,uuid,integer,boolean) from public,anon;
grant execute on function public.save_coaching_report_schedule(uuid,uuid,integer,text,text,text,uuid,integer,boolean) to authenticated;

create or replace function public.next_coaching_report_occurrence(p_at timestamptz,p_cadence text,p_zone text,p_after timestamptz)
returns timestamptz language plpgsql stable set search_path=public,pg_temp as $$
declare local_time timestamp; result timestamptz; periods integer; days integer;
begin
 if p_at is null or p_after is null or not isfinite(p_at) or not isfinite(p_after)
  or p_cadence is null or p_cadence not in ('daily','weekly') or not exists(select 1 from pg_timezone_names where name=p_zone) then raise exception 'Invalid schedule'; end if;
 days=case when p_cadence='weekly' then 7 else 1 end;
 local_time=p_at at time zone p_zone;
 periods=greatest(0,floor(extract(epoch from ((p_after at time zone p_zone)-local_time))/86400/days)::integer);
 local_time=local_time+periods*days*interval '1 day';
 loop
  local_time=local_time+days*interval '1 day';
  result=local_time at time zone p_zone;
  exit when result>p_after;
 end loop;
 return result;
end $$;
revoke all on function public.next_coaching_report_occurrence(timestamptz,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.next_coaching_report_occurrence(timestamptz,text,text,timestamptz) to service_role;

create or replace function public.finish_coaching_report_schedule(p_id uuid,p_lease uuid,p_report uuid,p_error text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.coaching_report_schedules;
begin
 select * into s from coaching_report_schedules where id=p_id and lease_token=p_lease for update;
 if s.id is null then return false; end if;
 if p_error is null and not exists(select 1 from coaching_reports where id=p_report and organization_id=s.organization_id and rep_id=s.rep_id and status='completed') then
  raise exception 'The completed publication does not match this schedule'; end if;
 update coaching_report_schedules set next_run_at=case when p_error is null then public.next_coaching_report_occurrence(s.next_run_at,s.cadence,s.time_zone,now()) else s.next_run_at end,
  last_report_id=coalesce(p_report,s.last_report_id),last_error=p_error,lease_token=null,lease_expires_at=null,version=version+1 where id=s.id;
 return true;
end $$;
revoke all on function public.finish_coaching_report_schedule(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_coaching_report_schedule(uuid,uuid,uuid,text) to service_role;
create trigger report_schedule_audit after insert or update on public.coaching_report_schedules for each row execute function public.audit_coaching_change();
