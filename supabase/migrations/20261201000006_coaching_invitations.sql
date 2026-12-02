create table public.coaching_invitations(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id) on delete cascade,
 target_user_id uuid not null references auth.users(id) on delete cascade,email text not null,role text not null check(role in ('admin','manager','member')),
 invited_by uuid not null references auth.users(id),team_id uuid references public.coaching_teams(id) on delete cascade,name text not null default '',
 status text not null default 'pending' check(status in ('pending','accepted','revoked')),
 expires_at timestamptz not null default now()+interval '7 days',accepted_at timestamptz,created_at timestamptz not null default now()
);
create unique index one_pending_coaching_invite on public.coaching_invitations(organization_id,target_user_id) where status='pending';
alter table public.coaching_invitations enable row level security;
create policy invitations_read on public.coaching_invitations for select to authenticated using(public.coaching_session_verified() and
 (target_user_id=auth.uid() or (invited_by=auth.uid() and public.is_org_member(organization_id,auth.uid())) or public.is_org_admin(organization_id,auth.uid())));
revoke all on public.coaching_invitations from public,anon,authenticated;
grant select on public.coaching_invitations to authenticated;
grant all on public.coaching_invitations to service_role;

create function public.issue_coaching_invitation(p_org uuid,p_user uuid,p_email text,p_role text,p_caller uuid,p_team uuid default null,p_name text default '')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare caller_role text; invitation public.coaching_invitations; existing_role text; existing_rep uuid;
begin
 select role::text into caller_role from organization_members where organization_id=p_org and user_id=p_caller;
 if caller_role is null or caller_role not in ('owner','admin','manager') or p_role is null or p_role not in ('admin','manager','member') then raise exception 'Invitation scope is not authorized' using errcode='42501'; end if;
 if caller_role='manager' and (p_role<>'member' or p_team is null or not exists(select 1 from coaching_teams where id=p_team and organization_id=p_org and manager_id=p_caller)) then raise exception 'Managers may invite only agents to their own teams' using errcode='42501'; end if;
 if p_team is not null and (p_role<>'member' or length(trim(p_name)) not between 1 and 120 or not exists(select 1 from coaching_teams where id=p_team and organization_id=p_org)) then raise exception 'Choose a valid team and representative name'; end if;
 if not exists(select 1 from auth.users where id=p_user and lower(email)=lower(trim(p_email))) then raise exception 'Invitation identity does not match the auth account'; end if;
 select role::text into existing_role from organization_members where organization_id=p_org and user_id=p_user;
 if existing_role is not null then
  if caller_role='manager' and existing_role<>'member' then raise exception 'This account already has a privileged workspace role' using errcode='42501'; end if;
  if p_team is not null then existing_rep=public.attach_coaching_agent(p_org,p_user,p_caller,p_team,p_name,p_email); end if;
  return jsonb_build_object('status','already_member','user_id',p_user,'organization_id',p_org,'rep_id',existing_rep);
 end if;
 perform 1 from organizations where id=p_org for update;
 update coaching_invitations set status='revoked' where organization_id=p_org and target_user_id=p_user and status='pending';
 insert into coaching_invitations(organization_id,target_user_id,email,role,invited_by,team_id,name)
 values(p_org,p_user,lower(trim(p_email)),p_role,p_caller,p_team,trim(p_name)) returning * into invitation;
 insert into notifications(user_id,type,message) values(p_user,'coaching_invitation','You have a pending workspace invitation. Open your account invitations to review and accept it.');
 return jsonb_build_object('status','invited','user_id',p_user,'invitation_id',invitation.id,'expires_at',invitation.expires_at,'organization_id',p_org);
end $$;
revoke all on function public.issue_coaching_invitation(uuid,uuid,text,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.issue_coaching_invitation(uuid,uuid,text,text,uuid,uuid,text) to service_role;

create function public.accept_coaching_invitation(p_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare i public.coaching_invitations; caller_role text; rep uuid; target_email text; confirmed boolean;
begin
 if not public.coaching_session_verified() then raise exception 'Complete account verification before accepting' using errcode='42501'; end if;
 select * into i from coaching_invitations where id=p_id and target_user_id=auth.uid() for update;
 if i.id is null then return jsonb_build_object('status','unavailable'); end if;
 if i.status='accepted' then return jsonb_build_object('status','already_accepted','organization_id',i.organization_id); end if;
 if i.status='revoked' then return jsonb_build_object('status','revoked'); end if;
 if i.expires_at<=now() then return jsonb_build_object('status','expired'); end if;
 select email,email_confirmed_at is not null into target_email,confirmed from auth.users where id=auth.uid();
 if not coalesce(confirmed,false) or lower(target_email)<>i.email then raise exception 'Verify the invited email before accepting' using errcode='42501'; end if;
 select role::text into caller_role from organization_members where organization_id=i.organization_id and user_id=i.invited_by;
 if caller_role is null or caller_role not in ('owner','admin','manager') or (caller_role='manager' and (i.role<>'member' or i.team_id is null or not exists(select 1 from coaching_teams where id=i.team_id and organization_id=i.organization_id and manager_id=i.invited_by))) then
  update coaching_invitations set status='revoked' where id=i.id;return jsonb_build_object('status','revoked'); end if;
 if i.team_id is not null then
  rep=public.attach_coaching_agent(i.organization_id,auth.uid(),i.invited_by,i.team_id,i.name,i.email);
 else
  insert into organization_members(organization_id,user_id,role) values(i.organization_id,auth.uid(),i.role::public.org_role) on conflict(organization_id,user_id) do nothing;
 end if;
 update coaching_invitations set status='accepted',accepted_at=clock_timestamp() where id=i.id;
 return jsonb_build_object('status','accepted','organization_id',i.organization_id,'rep_id',rep);
end $$;
revoke all on function public.accept_coaching_invitation(uuid) from public,anon;
grant execute on function public.accept_coaching_invitation(uuid) to authenticated;
create trigger invitations_audit after insert or update on public.coaching_invitations for each row execute function public.audit_coaching_change();
