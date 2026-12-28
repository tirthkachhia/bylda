-- The HTTP queue must never carry a reusable service-role key. Bind each
-- scheduled request to one function and consume its ticket only once.
create schema if not exists bylda_cron;
revoke all on schema bylda_cron from public, anon, authenticated, service_role;
create table bylda_cron.pending (
  slug text primary key check (slug in ('sequence-runner','forecast-rollup','cs-health')),
  ticket uuid not null,
  expires_at timestamptz not null
);
revoke all on bylda_cron.pending from public, anon, authenticated, service_role;

create function public.consume_bylda_cron_ticket(p_slug text, p_ticket uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
begin
  delete from bylda_cron.pending
  where slug = p_slug and ticket = p_ticket and expires_at > clock_timestamp();
  return found;
end $$;
revoke all on function public.consume_bylda_cron_ticket(text,uuid) from public, anon, authenticated;
grant execute on function public.consume_bylda_cron_ticket(text,uuid) to service_role;

create function bylda_cron.dispatch(project_url text, target text)
returns bigint language plpgsql security invoker set search_path = pg_catalog as $$
declare
  nonce uuid := gen_random_uuid();
begin
  if project_url is null or project_url !~ '^https://[a-z0-9]{20}[.]supabase[.]co$' then
    raise exception 'Expected a Supabase project URL';
  end if;
  insert into bylda_cron.pending(slug,ticket,expires_at)
  values(target,nonce,clock_timestamp() + interval '90 seconds')
  on conflict (slug) do update set ticket=excluded.ticket, expires_at=excluded.expires_at;
  return net.http_post(
    url := project_url || '/functions/v1/' || target,
    headers := jsonb_build_object('Content-Type','application/json','X-Bylda-Cron',nonce),
    body := '{"internal":true}'::jsonb,
    timeout_milliseconds := 60000
  );
end $$;
revoke all on function bylda_cron.dispatch(text,text) from public, anon, authenticated, service_role;

-- Resolve the project URL once at install time. Set app.settings.supabase_url
-- locally for the migration or call configure(url) as postgres after provisioning.
create function bylda_cron.configure(project_url text)
returns void language plpgsql security invoker set search_path = pg_catalog as $$
declare
  job record;
begin
  if project_url is null or project_url !~ '^https://[a-z0-9]{20}[.]supabase[.]co$' then
    raise exception 'Expected a Supabase project URL';
  end if;
  for job in
    select j.jobid, targets.slug from cron.job j join (values
      ('sequence-runner-15min','sequence-runner'),
      ('forecast-rollup-nightly','forecast-rollup'),
      ('cs-health-nightly','cs-health')
    ) as targets(jobname,slug) on j.jobname = targets.jobname
    where j.username = current_user
  loop
    perform cron.alter_job(job.jobid, command := format(
      'select bylda_cron.dispatch(%L, %L)', project_url, job.slug));
  end loop;
end $$;
revoke all on function bylda_cron.configure(text) from public, anon, authenticated, service_role;
do $$
declare
  project_url text := nullif(current_setting('app.settings.supabase_url',true),'');
begin
  if project_url is not null and to_regnamespace('cron') is not null then
    perform bylda_cron.configure(project_url);
  end if;
end $$;
notify pgrst, 'reload schema';
