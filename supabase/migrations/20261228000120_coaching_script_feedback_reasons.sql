begin;

alter table public.coaching_script_ratings
  add column if not exists reason text;

alter table public.coaching_script_ratings
  add constraint coaching_script_ratings_reason_check
  check (reason is null or (
    not useful and reason in (
      'wrong_context', 'unsupported_claim', 'too_generic', 'awkward_to_say', 'other'
    )
  ));

create view coaching_ops.feedback_reasons as
select
  r.organization_id,
  v.run_id,
  r.call_id,
  v.reason,
  count(*) as responses
from public.coaching_script_ratings v
join public.coaching_canonical_runs r on r.id = v.run_id
where not v.useful and v.reason is not null
  and v.updated_at >= now() - interval '24 hours'
group by r.organization_id, v.run_id, r.call_id, v.reason;

revoke all on coaching_ops.feedback_reasons from public, anon, authenticated;

-- The current-script alert should not count a vote on a superseded rehearsal.
create or replace view coaching_ops.feedback as
select r.call_id, count(*) filter (where v.useful) positive,
  count(*) filter (where not v.useful) negative
from public.coaching_script_ratings v
join public.coaching_canonical_runs r on r.id = v.run_id
where v.updated_at >= now() - interval '24 hours'
  and r.id = (
    select newer.id from public.coaching_canonical_runs newer
    where newer.call_id = r.call_id and newer.organization_id = r.organization_id
    order by newer.completed_at desc, newer.id desc
    limit 1
  )
group by r.call_id;

revoke all on coaching_ops.feedback from public, anon, authenticated;

commit;
