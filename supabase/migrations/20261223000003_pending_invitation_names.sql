-- A pending invitee is not a member yet. Return only the invitation ID and
-- display name, with the same identity and inviter checks used at acceptance.
create function public.pending_coaching_invitation_names()
returns table (invitation_id uuid, workspace_name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select i.id, o.name
  from public.coaching_invitations i
  join public.organizations o on o.id = i.organization_id
  join auth.users u on u.id = i.target_user_id
  join public.organization_members m on m.organization_id = i.organization_id
    and m.user_id = i.invited_by
  where i.target_user_id = auth.uid() and public.coaching_session_verified()
    and u.email_confirmed_at is not null and lower(u.email) = i.email
    and i.status = 'pending' and i.expires_at > now()
    and (m.role in ('owner','admin') or (
      m.role = 'manager' and i.role = 'member' and exists (
        select 1 from public.coaching_teams t where t.id = i.team_id
          and t.organization_id = i.organization_id and t.manager_id = i.invited_by
      )
    ))
  order by i.created_at desc, i.id
  limit 100
$$;
revoke all on function public.pending_coaching_invitation_names() from public, anon;
grant execute on function public.pending_coaching_invitation_names() to authenticated;
notify pgrst, 'reload schema';
