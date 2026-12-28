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

commit;
