begin;
-- The worker and Edge functions use separate ledgers. Only use worker resource
-- keys here. Ask and playbook already have per-request Edge receipts.
create or replace view coaching_ops.recorded_spend as
with worker as (
 select c.id as call_id, u.created_at as at, u.actual_cost_usd::numeric as usd,
 case when u.resource_key='coaching-transcriber' then 'audio' else 'scoring' end stage,
 (u.status='failed' or (u.resource_key='coaching-jev' and coalesce(u.metadata->>'failed','0')~'^[1-9][0-9]*$')) as failed
 from public.usage_events u join public.calls c on
 c.organization_id=u.organization_id and c.id::text=u.metadata->>'call_id'
 where u.created_at>=greatest(now()-interval '24 hours',(select starts from coaching_ops.config))
 and u.resource_key in ('coaching-transcriber','coaching-jev')
), all_events as (
 select call_id,at,usd,stage,failed from worker
 union all
 select call_id,at,estimated_usd,stage,state in ('failed','timeout','rejected')
 from public.coaching_inference_events
 where at>=now()-interval '24 hours' and call_id is not null and state<>'capacity'
)
select call_id,max(at) last_at,
 sum(usd) filter(where stage in ('native','canonical')) analysis_usd,
 sum(usd) filter(where stage='audio') audio_usd,
 sum(usd) filter(where stage='scoring') scoring_usd,
 sum(usd) filter(where stage in ('ask','practice')) optional_usd,
 sum(usd) filter(where stage not in ('ask','practice')) processing_usd,
 sum(usd) total_recorded_usd,
 count(*) filter(where usd is null) unknown_receipts,
 count(*) filter(where stage in ('audio','scoring') and failed) worker_failures,
 count(*) filter(where stage in ('ask','practice') and failed) optional_failures
from all_events group by call_id;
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
union all select call_id, 'script_not_useful' from coaching_ops.feedback where negative>0
union all
select call_id, reason from coaching_ops.recorded_spend r cross join lateral (
 values ('processing_over_cent',r.processing_usd>=0.01 and (r.audio_usd is not null or r.scoring_usd is not null)),
 ('worker_failure',r.worker_failures>0),('optional_failure',r.optional_failures>0),
 ('optional_over_cent',r.optional_usd>=0.01)
) as v(reason,flag) where flag;
select coaching_ops.check_health();
commit;
