-- A rehearsal is neither a scored observation nor a transcript reply.
-- Only the Edge function can see cached entries. It checks current call access,
-- source, run and workspace version on every read and after generation.
create table public.coaching_next_call_practice (
  run_id uuid not null,
  organization_id uuid not null,
  version integer not null,
  revision text not null,
  token uuid not null default gen_random_uuid(),
  started_at timestamptz not null default now(),
  result jsonb,
  primary key (run_id,version,revision),
  foreign key (run_id,organization_id) references public.coaching_canonical_runs(id,organization_id) on delete cascade,
  foreign key (organization_id,version) references public.sales_context_versions(organization_id,version) on delete cascade
);
alter table public.coaching_next_call_practice enable row level security;
revoke all on public.coaching_next_call_practice from public, anon, authenticated;
grant select,insert,update,delete on public.coaching_next_call_practice to service_role;
notify pgrst, 'reload schema';
