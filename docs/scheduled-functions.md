# Scheduled Edge Functions

The existing sequence runner, forecast rollup and customer health jobs use pg_cron and pg_net. The database issues a one-use ticket valid for 90 seconds for each invocation. A newer ticket for the same function replaces any unused ticket. Only the Edge Function's service client can consume a ticket. Scheduled calls never put a service key in the job text or HTTP queue.

## Provisioning

1. Deploy `sequence-runner`, `forecast-rollup` and `cs-health` with their shared ticket helper and existing function settings. The handlers also accept the original service-role calls.
2. Apply migration `20261228000202_scheduled_function_tickets.sql`. If the session has `app.settings.supabase_url`, the migration configures the existing jobs automatically.
3. Otherwise run the following as the job owner after substituting the target project's URL. This preserves each existing job's ID, schedule and enabled state. Repeat after changing the project URL or recreating the jobs.

```sql
select bylda_cron.configure('https://<project-ref>.supabase.co');
```

## Checking a scheduled run

Check both the job and its HTTP response. A successful cron run establishes that the request was queued. Use the Edge Function logs to confirm the handler's result. Avoid manually running a sequence job against live contacts.

```sql
select j.jobname, r.start_time, r.status, r.return_message
from cron.job j join cron.job_run_details r using(jobid)
where j.jobname in ('sequence-runner-15min','forecast-rollup-nightly','cs-health-nightly')
order by r.start_time desc limit 12;

select slug, expires_at from bylda_cron.pending;

select id, created, status_code, timed_out, error_msg
from net._http_response
where created > now() - interval '30 minutes'
order by created desc limit 20;
```

An expired pending row indicates an unredeemed ticket. Check the project's URL, deployed function version, PostgREST schema cache and network delivery. The next run replaces the expired ticket. Keep ticket values out of logs.
