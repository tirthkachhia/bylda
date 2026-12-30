-- Only service role may insert. No transcript, script text, or raw error messages.
begin;
create table if not exists public.coaching_inference_events (
 id uuid primary key default gen_random_uuid(), at timestamptz not null default now(),
 call_id uuid references public.calls(id) on delete cascade,
 stage text not null check(stage in ('native','canonical','practice','ask','playbook')),
 model text not null, pass text not null, tier text not null,
 input_tokens integer check(input_tokens>=0), output_tokens integer check(output_tokens>=0),
 estimated_usd numeric(14,10) check(estimated_usd>=0),
 state text not null check(state in ('ok','rejected','capacity','timeout','failed'))
);
alter table public.coaching_inference_events enable row level security;
revoke all on public.coaching_inference_events from public,anon,authenticated;
grant insert,select on public.coaching_inference_events to service_role;
create index if not exists coaching_inference_recent on public.coaching_inference_events(at desc,call_id);
create schema if not exists coaching_ops;
revoke all on schema coaching_ops from public,anon,authenticated;
create table if not exists coaching_ops.config(id boolean primary key default true check(id), starts timestamptz not null default now());
insert into coaching_ops.config default values on conflict do nothing;
create table if not exists coaching_ops.alerts (
 call_id uuid references public.calls(id) on delete cascade,
 reason text not null, opened_at timestamptz not null default now(),
 last_seen timestamptz not null default now(), resolved_at timestamptz,
 primary key(call_id,reason)
);
create or replace view coaching_ops.recent as
with costs as (
 select call_id, sum(estimated_usd) usd,count(*) attempts,count(*) filter(where state='capacity') capacity,
 count(*) filter(where state in ('timeout','failed','rejected')) errors,
 count(*) filter(where estimated_usd is null and state<>'capacity') unknown_cost,
 max(at) last_at from public.coaching_inference_events
 where at>=now()-interval '24 hours' and stage in ('native','canonical') group by 1
), scripts as (
 select j.call_id,j.updated_at,j.status,j.results->0->'terra' packet,
 count(*) over(partition by j.organization_id, lower(trim(j.results#>>'{0,terra,practice,question}'))) same_question
 from public.coaching_canonical_jobs j where j.updated_at>=greatest(now()-interval '24 hours',(select starts from coaching_ops.config))
), native as (
 select c.id call_id,c.metadata->>'coaching_stage' stage,
 (c.metadata->>'coaching_updated_at')::timestamptz updated_at
 from public.calls c where c.metadata->>'coaching_stage' in ('analysis_failed','failed','transcription_failed','analyzing','scoring','transcribing','queued','analyzed')
 and c.metadata->>'coaching_updated_at' >= to_char(greatest(now()-interval '24 hours',(select starts from coaching_ops.config)) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
 and pg_input_is_valid(c.metadata->>'coaching_updated_at','timestamptz')
)
select coalesce(c.call_id,s.call_id,n.call_id) call_id,
 greatest(c.last_at,s.updated_at,n.updated_at) updated_at,
 c.usd,c.attempts,c.capacity,c.errors,c.unknown_cost,n.stage,s.status,
 s.packet->>'revision' revision,
 case when s.status='completed' and s.packet is not null then
   case when nullif(trim(s.packet#>>'{practice,question}'),'') is null then 'withheld'
        when nullif(trim(s.packet#>>'{practice,follow}'),'') is null then 'incomplete'
        when s.same_question>1 then 'repeated' else 'available' end end script,
 case when s.packet is not null then coalesce(jsonb_array_length(s.packet#>'{finding,actionEvidence}'),0)>0 end action_cited,
 case when s.packet is not null then coalesce(jsonb_array_length(s.packet#>'{finding,evidence}'),0)>0 end evidence_cited
 from costs c full join scripts s using(call_id) full join native n using(call_id);
create or replace view coaching_ops.issues as
select call_id, reason from coaching_ops.recent r cross join lateral (
 values ('over_cent',r.usd>=0.01),('provider_error',r.errors>0),('capacity_rejections',r.capacity>=3),
 ('missing_receipt',r.unknown_cost>0 or (r.revision is not null and r.usd is null)),
 ('failed_job',r.status='failed' or r.stage like '%failed'),
 ('stalled',r.updated_at<now()-interval '20 minutes' and
    (r.status in ('queued','processing') or r.stage in ('analyzing','scoring','queued','transcribing') or (r.stage='analyzed' and r.status is null))),
 ('missing_action',not r.action_cited),('missing_evidence',not r.evidence_cited),
 ('script_'||r.script,r.script in ('withheld','repeated','incomplete'))
) as v(reason,flag) where flag;
create or replace function coaching_ops.check_health() returns void language plpgsql
set search_path=pg_catalog,pg_temp as $$
begin
 insert into coaching_ops.alerts(call_id,reason) select call_id, reason from coaching_ops.issues
 on conflict(call_id,reason) do update set last_seen=now(), resolved_at=null,
 opened_at=case when alerts.resolved_at is null then alerts.opened_at else now() end;
 update coaching_ops.alerts set resolved_at=now() where resolved_at is null and last_seen<now();
 delete from public.coaching_inference_events where at < now()-interval '90 days';
 delete from coaching_ops.alerts where resolved_at < now()-interval '90 days';
end $$;
revoke all on function coaching_ops.check_health() from public,anon,authenticated;
select coaching_ops.check_health();
-- Fresh preview databases do not always have pg_cron installed.
do $schedule$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('bylda-coaching-health','*/5 * * * *','select coaching_ops.check_health()');
  end if;
end
$schedule$;
commit;
