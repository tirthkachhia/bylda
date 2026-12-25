-- Versioned workspace sales context. Writes go through the checked RPC only.
create function public.valid_sales_context(p_context jsonb)
returns boolean language plpgsql immutable set search_path=pg_catalog as $$
declare k text; lo integer; hi integer; v text;
begin
  if jsonb_typeof(p_context) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(p_context)) <> 7
     or not (p_context ?& array['industry','offer','goal','buyer','playbook','wins','enabled'])
     or jsonb_typeof(p_context->'enabled') is distinct from 'boolean' then return false; end if;
  for k,lo,hi in select * from (values
    ('industry',1,100),('offer',1,600),('goal',0,240),('buyer',0,240),
    ('playbook',0,16000),('wins',0,4000)
  ) as bounds(k,lo,hi) loop
    if jsonb_typeof(p_context->k) is distinct from 'string' then return false; end if;
    v := p_context->>k;
    if char_length(v) not between lo and hi or (lo > 0 and v !~ '[^[:space:]]') then return false; end if;
  end loop;
  return true;
end $$;

create table public.sales_context_versions (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  version integer not null check (version > 0),
  context jsonb not null check (public.valid_sales_context(context)),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  primary key (organization_id,version)
);
alter table public.sales_context_versions enable row level security;
revoke all on public.sales_context_versions from public,anon,authenticated,service_role;
grant select on public.sales_context_versions to authenticated,service_role;

-- The helper reads membership without exposing other members' rows.
create function public.can_read_sales_context(p_org uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select public.coaching_session_verified() and exists (
    select 1 from public.organization_members
    where organization_id=p_org and user_id=auth.uid() and role::text in ('owner','manager')
  )
$$;
revoke all on function public.can_read_sales_context(uuid) from public,anon;
grant execute on function public.can_read_sales_context(uuid) to authenticated,service_role;
create policy sales_context_read on public.sales_context_versions for select to authenticated
  using (public.can_read_sales_context(organization_id));

create function public.save_sales_context(p_org uuid,p_expected_version integer,p_context jsonb)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare actor uuid := auth.uid(); member_role text; current_version integer;
begin
  if actor is null or public.coaching_session_verified() is not true then
    raise exception 'Verified session required' using errcode='42501';
  end if;
  if p_org is null or p_expected_version is null or p_expected_version < 0 then
    raise exception 'Invalid workspace or expected version' using errcode='22023';
  end if;
  if public.valid_sales_context(p_context) is not true then
    raise exception 'Invalid sales context' using errcode='22023';
  end if;

  -- Serialize initial creation as well as subsequent versions for this workspace.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 812041));
  select role::text into member_role from public.organization_members
    where organization_id=p_org and user_id=actor for share;
  if member_role is null or member_role not in ('owner','manager') then
    raise exception 'Sales manager access required' using errcode='42501';
  end if;
  select coalesce(max(version),0) into current_version
    from public.sales_context_versions where organization_id=p_org;
  if current_version > 0 and member_role <> 'manager' then
    raise exception 'Sales manager access required to edit' using errcode='42501';
  end if;
  if current_version <> p_expected_version then
    raise exception 'Sales context version has changed' using errcode='40001';
  end if;
  insert into public.sales_context_versions(organization_id,version,context,created_by)
    values(p_org,current_version+1,p_context,actor);
  return current_version+1;
end $$;
revoke all on function public.save_sales_context(uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_sales_context(uuid,integer,jsonb) to authenticated;
