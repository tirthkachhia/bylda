# Production coaching operations

The global release switch is the server secret `BYLDA_COACHING_MODE=joint-v14`. The credential is `BYLDA_COACHING_API_KEY`. Workspace profile disablement remains in effect. With no profile the only offer context comes from the conversation. New saved-transcript jobs share Luna analysis and Terra verification when the checkpoint supports it. A standalone canonical job can use the evidence route. Longer or unsupported sources can use chunked review. Existing records are not automatically reprocessed.

The Supabase bridge schedules canonical analysis after the final native commit. Older workers can enqueue early. They still run separate scoring for new audio. Set the Cloudflare worker variable `BYLDA_COACHING_MODE=joint-v14` on the updated worker only after the bridge is active to run exchange scoring once and let the bridge start canonical review after analysis commits. The worker and database have independent release cycles.

## Health checks

Run the following in the production SQL editor with administrator access. No customer-facing grants are required.

```sql
select * from coaching_ops.recorded_spend order by last_at desc limit 100;
select * from coaching_ops.recent order by updated_at desc limit 100;
select reason,count(*),max(last_seen) from coaching_ops.alerts where resolved_at is null group by 1;
select stage, model, tier, state, count(*), sum(estimated_usd), count(*) filter(where estimated_usd is null)
 from public.coaching_inference_events where at>=now()-interval '24 hours' group by 1,2,3,4;
select d.status,d.end_time from cron.job_run_details d join cron.job j using(jobid)
 where j.jobname='bylda-coaching-health' order by start_time desc limit 5;
```

The private five-minute job tracks the last 24 hours and keeps event and resolved alert history for 90 days. Charges are estimated from returned token usage and tier. The cent threshold accumulates new native and canonical model calls per recording, including repeated analyses in that window. Optional Ask, playbook and practice requests appear separately in the events table. Audio, worker scoring, infrastructure and lost responses are outside that estimate. Check Edge logs for `coaching_meter_failed` if the receipt count is low. Capacity rejections have no usage.

Review failed jobs, unexpected standard-tier usage and stale processing first. Check cited evidence and repeated or withheld scripts in the authorized workspace. A withheld script can be appropriate. These indicators cannot measure factual accuracy or sales impact. Alert records stay in the database. No customer or team messages are sent.

## Rollback

If the new worker switch is active, revert that worker first. Set the Supabase secret `BYLDA_COACHING_MODE=off` to disable global routing. Keep per-org pilot secrets unset. Check the bridge, pending queues and the last successful analysis before retrying an individual failed call. Use the previous production GitHub commit to rebuild the frontend or restore the previous Vercel production deployment. The monitoring migration is additive and can remain installed. To stop the checks run `select cron.unschedule('bylda-coaching-health')`.

The call review asks “Would you use this script?” on shared rehearsals. Each viewer can change their own answer. A negative answer opens a review item at the next check. Read the current counts with `select * from coaching_ops.feedback`. Ratings apply to the specific analysis version and never trigger regeneration. Treat missing votes as unknown.

Negative ratings can include an optional predefined reason. An administrator can group
first-use feedback in `coaching_ops.feedback_reasons` by workspace and run. The view contains
reason counts rather than free-text comments or user IDs. The alert view counts votes
on the current run so a superseded script cannot keep its alert open. Apply the
feedback-reason migration before releasing the updated practice endpoint and frontend.

The recorded spend view combines native and canonical receipts with worker audio and scoring usage by call. It counts optional Ask and practice requests separately. Costs on a recording accumulate over a rolling 24 hours, including retries or repeated tests. Null categories mean no recorded charge in that category. Check for missing receipts before drawing conclusions. Repeated questions can take the optional total over one cent without exceeding the core analysis target. Workspace-wide requests with no single call are only in the stage breakdown.

## Fresh audio

Use `select * from coaching_ops.audio_health order by created_at desc` to reconcile new recordings for 24 hours. It starts at the upload, so a rejected credential can trigger `audio_configuration` even before a provider returns usage. Inspect failed attempts, missing stages and delayed jobs. Exclude test profiles with `where not excluded` when reporting customer results. Keep the total upload count and failure count alongside averages.

Only complete receipts get a model total and remaining infrastructure budget. The estimate includes transcription, exchange scoring, native analysis and canonical review. Add metered storage, network egress, compute, queues and allocated fixed charges before calling it all-in. Reconcile against provider invoices and include failed attempts. A positive remainder alone does not establish the target.
