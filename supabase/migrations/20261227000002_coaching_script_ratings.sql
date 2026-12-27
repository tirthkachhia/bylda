begin;
create table if not exists public.coaching_script_ratings (
 run_id uuid not null references public.coaching_canonical_runs(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 useful boolean not null, updated_at timestamptz not null default now(),
 primary key(run_id,user_id)
);
alter table public.coaching_script_ratings enable row level security;
revoke all on public.coaching_script_ratings from public,anon,authenticated;
grant select,insert,update on public.coaching_script_ratings to service_role;
create index if not exists coaching_script_ratings_recent on public.coaching_script_ratings(updated_at desc);
create or replace view coaching_ops.feedback as
 select r.call_id, count(*) filter(where v.useful) positive, count(*) filter(where not v.useful) negative
 from public.coaching_script_ratings v join public.coaching_canonical_runs r on r.id=v.run_id
 where v.updated_at>=now()-interval '24 hours' group by r.call_id;
create or replace view coaching_ops.issues as
select call_id, reason from coaching_ops.recent r cross join lateral (
 values ('over_cent',r.usd>=0.01),('provider_error',r.errors>0),('capacity_rejections',r.capacity>=3),
 ('missing_receipt',r.unknown_cost>0 or (r.revision is not null and r.usd is null)),
 ('failed_job',r.status='failed' or r.stage like '%failed'),
 ('stalled',r.updated_at<now()-interval '20 minutes' and
    (r.status in ('queued','processing') or r.stage in ('analyzing','scoring','queued','transcribing') or (r.stage='analyzed' and r.status is null))),
 ('missing_action',not r.action_cited),('missing_evidence',not r.evidence_cited),
 ('script_'||r.script,r.script in ('withheld','repeated','incomplete'))
) as v(reason,flag) where flag
union all select call_id, 'script_not_useful' from coaching_ops.feedback where negative>0;
select coaching_ops.check_health();
commit;
