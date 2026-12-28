begin;
-- Keep the combined unknown count for existing readers. Audio completeness uses only
-- the processing ledger, and call-bound optional work keeps its own alert.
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
 sum(usd) filter(where stage in ('ask','practice','playbook')) optional_usd,
 sum(usd) filter(where stage in ('native','canonical','audio','scoring')) processing_usd,
 sum(usd) total_recorded_usd,
 count(*) filter(where usd is null) unknown_receipts,
 count(*) filter(where stage in ('audio','scoring') and failed) worker_failures,
 count(*) filter(where stage in ('ask','practice','playbook') and failed) optional_failures,
 count(*) filter(where stage in ('native','canonical','audio','scoring') and usd is null) processing_unknown_receipts
from all_events group by call_id;

-- Supplied transcripts can wait for native analysis without entering the audio report.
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
 from public.calls c where (
   c.metadata->>'coaching_stage' in ('analysis_failed','failed','transcription_failed','analyzing','scoring','transcribing','queued','analyzed')
   or (c.metadata->>'coaching_stage'='transcribed' and c.metadata->>'transcription_status'='supplied')
 )
 and c.metadata->>'coaching_updated_at' >= to_char(greatest(now()-interval '24 hours',(select starts from coaching_ops.config)) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
 and pg_input_is_valid(c.metadata->>'coaching_updated_at','timestamptz')
 union all
 -- The browser can close after saving a TXT import but before queuing analysis.
 select c.id call_id, 'transcribed' stage, c.created_at updated_at
 from public.calls c
 where c.created_at>=greatest(now()-interval '24 hours',(select starts from coaching_ops.config))
 and c.metadata->>'transcription_status'='supplied'
 and nullif(c.metadata->>'coaching_stage','') is null
 and exists (
   select 1 from public.call_transcripts t
   where t.call_id=c.id and t.organization_id=c.organization_id
   and nullif(trim(t.transcript_text),'') is not null
 )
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
        when s.processing_unknown_receipts>0 then 'missing_cost'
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
    (r.status in ('queued','processing') or r.stage in ('analyzing','scoring','queued','transcribing','transcribed') or (r.stage='analyzed' and r.status is null))),
 ('missing_action',not r.action_cited),('missing_evidence',not r.evidence_cited),
 ('script_'||r.script,r.script in ('withheld','repeated','incomplete'))
) as v(reason,flag) where flag
union all select call_id, 'script_not_useful' from coaching_ops.feedback where negative>0
union all
select call_id, reason from coaching_ops.recorded_spend r cross join lateral (
 values ('processing_over_cent',r.processing_usd>=0.01 and (r.audio_usd is not null or r.scoring_usd is not null)),
 ('worker_failure',r.worker_failures>0),('optional_failure',r.optional_failures>0),
 ('optional_missing_receipt',r.unknown_receipts>r.processing_unknown_receipts),
 ('optional_over_cent',r.optional_usd>=0.01)
) as v(reason,flag) where flag
union all select call_id,'audio_'||receipt_state from coaching_ops.audio_health
 where receipt_state not in ('complete','processing')
 and (receipt_state<>'missing_stage' or created_at<now()-interval '5 minutes');

select coaching_ops.check_health();
commit;
