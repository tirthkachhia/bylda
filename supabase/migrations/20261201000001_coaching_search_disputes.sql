-- Search runs under the caller's RLS, including every transcript/contact lookup.
create or replace function public.coaching_search_calls(p_org uuid,p_query text)
returns setof public.calls language plpgsql stable security invoker set search_path=public,pg_temp as $$
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then
  raise exception 'Verified workspace access required' using errcode='42501';
 end if;
 if p_query is null or length(trim(p_query))=0 or length(p_query)>200 then
  raise exception 'Enter a search up to 200 characters' using errcode='22023';
 end if;
 return query select c.* from public.calls c where c.organization_id=p_org and (
  position(lower(trim(p_query)) in lower(concat_ws(' ',c.id::text,c.disposition,c.provider,c.metadata->>'original_filename')))>0
  or exists(select 1 from public.contacts t where t.id=c.contact_id and t.org_id=p_org
   and position(lower(trim(p_query)) in lower(concat_ws(' ',t.first_name,t.last_name,t.company)))>0)
  or exists(select 1 from public.reps r where r.id=c.rep_id and r.organization_id=p_org
   and position(lower(trim(p_query)) in lower(r.name))>0)
  or exists(select 1 from public.call_transcripts t where t.call_id=c.id and t.organization_id=p_org
   and position(lower(trim(p_query)) in lower(t.transcript_text))>0)
  or exists(select 1 from public.call_insights i where i.call_id=c.id and i.organization_id=p_org
   and position(lower(trim(p_query)) in lower(i.summary))>0)
 );
end $$;
revoke all on function public.coaching_search_calls(uuid,text) from public,anon;
grant execute on function public.coaching_search_calls(uuid,text) to authenticated;

-- Disputes preserve the source event and original assessment; only the review changes.
create table public.coaching_behavior_disputes (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 event_id uuid not null references public.coaching_behavior_events(id) on delete cascade,
 call_id uuid not null references public.calls(id) on delete cascade,
 rep_id uuid references public.reps(id) on delete set null,
 opened_by uuid not null references auth.users(id) on delete cascade,
 reason text not null check(length(trim(reason)) between 1 and 4000),
 original_assessment jsonb not null,
 status text not null default 'open' check(status in ('open','under_review','upheld','corrected')),
 resolution text not null default '', reviewed_by uuid references auth.users(id) on delete set null,
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(event_id,opened_by)
);
create index coaching_disputes_org_event on public.coaching_behavior_disputes(organization_id,event_id,status);
alter table public.coaching_behavior_disputes enable row level security;
create policy disputes_read on public.coaching_behavior_disputes for select to authenticated
using(public.coaching_can_view_call(organization_id,call_id));
revoke all on public.coaching_behavior_disputes from public,anon,authenticated;
grant select on public.coaching_behavior_disputes to authenticated;
grant all on public.coaching_behavior_disputes to service_role;

create or replace function public.open_coaching_dispute(p_event uuid,p_reason text)
returns public.coaching_behavior_disputes language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.coaching_behavior_events; d public.coaching_behavior_disputes;
begin
 select * into e from public.coaching_behavior_events where id=p_event;
 if e.id is null or not public.coaching_can_view_call(e.organization_id,e.call_id) then
  raise exception 'Source evidence is unavailable' using errcode='42501';
 end if;
 if p_reason is null or length(trim(p_reason)) not between 1 and 4000 then
  raise exception 'Enter a reason up to 4000 characters' using errcode='22023';
 end if;
 insert into public.coaching_behavior_disputes(organization_id,event_id,call_id,rep_id,opened_by,reason,original_assessment)
 values(e.organization_id,e.id,e.call_id,e.rep_id,auth.uid(),trim(p_reason),to_jsonb(e))
 on conflict(event_id,opened_by) do nothing;
 select * into d from public.coaching_behavior_disputes where event_id=e.id and opened_by=auth.uid();
 return d;
end $$;
create or replace function public.review_coaching_dispute(p_id uuid,p_version integer,p_status text,p_resolution text)
returns public.coaching_behavior_disputes language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.coaching_behavior_disputes;
begin
 select * into d from public.coaching_behavior_disputes where id=p_id for update;
 if d.id is null or not public.coaching_session_verified() or not public.coaching_can_view_call(d.organization_id,d.call_id)
  or not (public.is_org_admin(d.organization_id,auth.uid()) or public.coaching_can_manage_rep(d.organization_id,d.rep_id)) then
  raise exception 'Authorized manager review required' using errcode='42501';
 end if;
 if d.version is distinct from p_version then raise exception 'Dispute changed; reload before reviewing' using errcode='40001'; end if;
 if not ((d.status='open' and p_status='under_review') or (d.status='under_review' and p_status in ('upheld','corrected'))) then
  raise exception 'Invalid dispute transition' using errcode='22023';
 end if;
 if p_resolution is null or length(trim(p_resolution)) not between 1 and 4000 then
  raise exception 'Enter a review explanation up to 4000 characters' using errcode='22023';
 end if;
 update public.coaching_behavior_disputes set status=p_status,resolution=trim(p_resolution),reviewed_by=auth.uid(),
  version=version+1,updated_at=clock_timestamp() where id=p_id returning * into d;
 return d;
end $$;
revoke all on function public.open_coaching_dispute(uuid,text),public.review_coaching_dispute(uuid,integer,text,text) from public,anon;
grant execute on function public.open_coaching_dispute(uuid,text),public.review_coaching_dispute(uuid,integer,text,text) to authenticated;
create trigger disputes_audit after insert or update on public.coaching_behavior_disputes for each row execute function public.audit_coaching_change();
comment on column public.coaching_behavior_disputes.status is
 'Open/under_review/corrected are excluded from new aggregates. Upheld means the original interpretation was upheld. Existing report snapshots remain unchanged.';

alter table public.notifications add column organization_id uuid references public.organizations(id) on delete cascade;
create index notifications_workspace_user on public.notifications(organization_id,user_id,created_at desc);
create policy notifications_workspace_scope on public.notifications as restrictive for select to authenticated
using(organization_id is null or (public.coaching_session_verified() and public.is_org_member(organization_id,auth.uid())));
