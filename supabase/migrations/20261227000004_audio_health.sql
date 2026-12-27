begin;
-- A recording with no usage rows at all can be a failed import, never a free call.
-- Match only fresh audio (exclude supplied transcripts and old rescoring jobs).
create or replace view coaching_ops.audio_health as
with uploads as (
 select c.id call_id,c.created_at,c.metadata->>'coaching_stage' stage,
   coalesce(c.excluded_from_metrics,false) or coalesce(p.excluded_from_metrics,false) excluded,
   case when c.metadata->>'coaching_error' ~* 'API_KEY_INVALID|API key not valid|transcription credentials' then 'configuration'
        when c.metadata->>'coaching_stage' in ('failed','transcription_failed','analysis_failed') then 'failed'
        when nullif(c.metadata->>'scoring_error','') is not null then 'scoring' end failure
 from public.calls c left join public.reps p on p.id=c.rep_id and p.organization_id=c.organization_id
 where c.created_at>=greatest(now()-interval '24 hours',(select starts from coaching_ops.config))
 and nullif(c.metadata->>'audio_path','') is not null
 and c.metadata->>'transcription_status' is distinct from 'supplied'
), matched as (
 select u.*,s.audio_usd,s.scoring_usd,s.analysis_usd,s.processing_usd recorded_usd,
   s.unknown_receipts,r.status review_status,ss.duration_seconds,
   case when u.failure is not null then u.failure
        when s.worker_failures>0 or r.errors>0 then 'check_attempts'
        when s.unknown_receipts>0 then 'missing_cost'
        when u.stage='analyzed' and r.status='completed' then
          case when s.audio_usd is null or s.scoring_usd is null or s.analysis_usd is null
                    or ss.call_id is null or ss.exchange_count=0 or s.audio_usd<=0 or s.scoring_usd<=0
                    or s.analysis_usd<=0 or not exists(select 1 from public.call_exchange_scores x where x.call_id=u.call_id)
                    or not exists(select 1 from public.coaching_inference_events e where e.call_id=u.call_id and e.stage='native' and e.state='ok' and e.estimated_usd is not null)
                    or not exists(select 1 from public.coaching_inference_events e where e.call_id=u.call_id and e.stage='canonical' and e.state='ok' and e.estimated_usd is not null)
               then 'missing_stage' else 'complete' end
        when u.created_at<now()-interval '30 minutes' then 'delayed'
        else 'processing' end receipt_state
 from uploads u left join coaching_ops.recorded_spend s using(call_id)
 left join coaching_ops.recent r using(call_id)
 left join public.call_score_summaries ss using(call_id)
)
select *,case when receipt_state='complete' then recorded_usd end model_usd,
 case when receipt_state='complete' then 0.01-recorded_usd end remaining_for_infrastructure_usd
 from matched;
revoke all on coaching_ops.audio_health from public,anon,authenticated;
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
) as v(reason,flag) where flag
union all select call_id,'audio_'||receipt_state from coaching_ops.audio_health
 where receipt_state not in ('complete','processing')
 and (receipt_state<>'missing_stage' or created_at<now()-interval '5 minutes');
select coaching_ops.check_health();
commit;
