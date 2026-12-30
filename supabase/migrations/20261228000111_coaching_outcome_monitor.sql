-- Daily holdouts with disjoint buyers. No recordings, lead IDs or script text.
begin;
create table coaching_ops.outcome_history (
  organization_id uuid not null,
  rep_id uuid not null references public.reps(id) on delete cascade,
  profile_version integer not null,
  evaluated_on date not null,
  report jsonb not null,
  primary key (organization_id,rep_id,profile_version,evaluated_on)
);
revoke all on coaching_ops.outcome_history from public,anon,authenticated;
create index coaching_outcome_history_day on coaching_ops.outcome_history(evaluated_on);

-- Bounded, idempotent catch-up. UTC midnight fixes the holdout boundary
-- regardless of job delays. A disabled latest profile never falls back.
create function coaching_ops.evaluate_outcomes() returns integer
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare
  cutoff timestamptz := date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
  day_key date := (cutoff at time zone 'UTC')::date;
  item record; packet jsonb; completed integer := 0;
begin
  if not pg_try_advisory_xact_lock(1679,280111) then return 0; end if;
  delete from coaching_ops.outcome_history where evaluated_on <= day_key-90;
  for item in
    select r.organization_id,r.id,v.version
    from public.reps r
    cross join lateral (
      select x.version,x.context,x.created_at from public.sales_context_versions x
      where x.organization_id=r.organization_id order by x.version desc limit 1
    ) v
    where not r.excluded_from_metrics and v.context->'enabled'='true'::jsonb
      and v.created_at < cutoff
      and exists(select from public.coaching_sales_links l
        where l.organization_id=r.organization_id and l.rep_id=r.id and l.removed_at is null
          and l.linked_at<cutoff and l.linked_at>=v.created_at)
      and not exists(select from coaching_ops.outcome_history h
        where h.organization_id=r.organization_id and h.rep_id=r.id and h.profile_version=v.version
        and h.evaluated_on=day_key)
    order by r.organization_id,r.id limit 25
  loop
    begin
      packet := public.coaching_outcome_evaluation(item.organization_id,item.id,item.version,
        cutoff - interval '30 days',cutoff);
      if packet is null then continue; end if;
    exception when others then
      -- Isolate bad imports so one failure cannot starve later work.
      packet := jsonb_build_object('state','failed','sqlstate',sqlstate);
    end;
    insert into coaching_ops.outcome_history values
      (item.organization_id,item.id,item.version,day_key,packet) on conflict do nothing;
    completed := completed+1;
  end loop;
  return completed;
end $$;
revoke all on function coaching_ops.evaluate_outcomes() from public,anon,authenticated;
-- Fresh preview databases do not always have pg_cron installed.
do $schedule$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('bylda-coaching-outcomes','7,22,37,52 * * * *','select coaching_ops.evaluate_outcomes()');
  end if;
end
$schedule$;
commit;
