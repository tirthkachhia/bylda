-- The membership table also has an id. Correlate to the outer workspace explicitly.
alter policy org_member_select on public.organizations
  using (
    auth.uid() = owner_id
    or exists (
      select 1 from public.organization_members om
      where om.organization_id = organizations.id and om.user_id = auth.uid()
    )
  );
