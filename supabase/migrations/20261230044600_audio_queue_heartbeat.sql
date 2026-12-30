-- The uploader offers a retry after two hours without a heartbeat. Only
-- confirm work that is really waiting on a provider pause and has no lease.
-- A broken dispatcher, expired pause, or missing queue row must still go stale.
create or replace function bylda_cron.drain_audio(project_url text)
returns void language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if exists(select from public.coaching_audio_capacity where paused_until>now()) then
   with waiting as (
     select c.id
     from public.coaching_audio_waiting w
     join public.calls c on c.id=w.call_id
     where c.metadata->>'coaching_stage'='queued'
       and c.metadata->>'transcription_status'='queued'
       and not c.excluded_from_metrics
       and coalesce(w.sent_until,'-infinity')<=now()
       and coalesce(c.metadata->>'coaching_updated_at','') <
         to_char((now()-interval '1 hour') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')
       and not exists(select from public.coaching_transcription_claims l where l.call_id=c.id and l.lease_expires_at>now())
       and not exists(select from public.call_transcripts t where t.call_id=c.id)
     order by w.queued_at,c.id limit 50 for update of c skip locked
   )
   update public.calls c set metadata=c.metadata||jsonb_build_object('coaching_updated_at',now())
     from waiting w where c.id=w.id;
   return;
 end if;
 if exists(select from public.coaching_audio_waiting where due_at<=now() and coalesce(sent_until,'-infinity')<=now())
 and exists(select from public.coaching_audio_capacity where paused_until<=now()
   and (select count(*) from public.coaching_transcription_claims where lease_expires_at>now())<slots)
 then perform bylda_cron.dispatch(project_url,'coaching-audio-drain'); end if;
end $$;
