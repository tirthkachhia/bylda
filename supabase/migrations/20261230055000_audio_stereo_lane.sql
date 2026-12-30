-- An operator can opt selected saved WAVs into a separate, bounded lane.
-- The request itself cannot select a model, skip a lease or reset a pause.
alter table public.coaching_audio_waiting add column stereo boolean not null default false,
  add column stereo_attempts int not null default 0;
alter table public.coaching_transcription_claims add column stereo boolean not null default false;
alter table public.coaching_audio_capacity add column stereo_pause timestamptz not null default '-infinity';

create function public.defer_stereo_audio(p_call uuid,p_delivery text,p_reason text,p_seconds int)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare backoff boolean; retry_at timestamptz;
begin
 if p_reason is null or p_reason not in ('rate_limit','transport','upstream','access','quota','format','version','quality','handoff','short','roles','interrupted') then return false; end if;
 perform 1 from public.coaching_audio_capacity where singleton for update;
 perform 1 from public.calls where id=p_call for update;
 if not exists(select from public.coaching_transcription_claims where call_id=p_call and delivery_id=p_delivery and stereo and lease_expires_at>now())
 or exists(select from public.call_transcripts where call_id=p_call) then return false; end if;
 backoff:=p_reason in ('rate_limit','transport','upstream','access','quota');
 retry_at:=now()+make_interval(secs=>greatest(90,least(86400,p_seconds),case when p_reason in ('access','quota') then 3600 else 0 end));
 if backoff then
   update public.coaching_audio_capacity set stereo_pause=greatest(stereo_pause,retry_at) where singleton;
 end if;
 update public.coaching_audio_waiting set stereo=backoff and stereo_attempts<2,
  stereo_attempts=stereo_attempts+1,reason='stereo_'||p_reason,due_at=retry_at,sent_until=null
 where call_id=p_call and stereo;
 if not found then return false; end if;
 update public.calls set metadata=metadata||jsonb_build_object('coaching_stage','queued','transcription_status','queued',
 'coaching_updated_at',now(),'coaching_error',null,'stereo_deferred',p_reason) where id=p_call;
 return true;
end $$;
revoke all on function public.defer_stereo_audio(uuid,text,text,int) from public,anon,authenticated;
grant execute on function public.defer_stereo_audio(uuid,text,text,int) to service_role;

create or replace function public.claim_coaching_transcription(p_call uuid,p_org uuid,p_user uuid,p_path text,p_delivery text)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare target public.calls%rowtype; cap public.coaching_audio_capacity; active text; dual_track boolean;
begin
  select * into cap from public.coaching_audio_capacity where singleton for update;
  select * into target from public.calls where id=p_call for update;
  if not found or target.organization_id is distinct from p_org or target.user_id is distinct from p_user
    or target.metadata->>'audio_path' is distinct from p_path then raise exception 'Invalid transcription source'; end if;
  if exists(select 1 from public.call_insights where call_id=p_call) then return 'complete'; end if;
  if exists(select 1 from public.call_transcripts where call_id=p_call) then return 'saved'; end if;
  select delivery_id into active from public.coaching_transcription_claims where call_id=p_call and lease_expires_at>now();
  if active is not null and active<>p_delivery then return 'busy'; end if;
  dual_track:=right(p_path,4)='.wav' and exists(select from public.coaching_audio_waiting where call_id=p_call and stereo);
  if (case when dual_track then cap.stereo_pause else cap.paused_until end)>now() or exists(select from public.coaching_audio_waiting where call_id=p_call and due_at>now())
    or (active is null and (select count(*) from public.coaching_transcription_claims where lease_expires_at>now() and stereo=dual_track)>=case when dual_track then 2 when cap.failures>0 then 1 else cap.slots end) then
    insert into public.coaching_audio_waiting(call_id) values(p_call)
      on conflict(call_id) do update set sent_until=null;
    return 'busy';
  end if;
  insert into public.coaching_transcription_claims(call_id,delivery_id,lease_expires_at,stereo)
  values(p_call,p_delivery,now()+interval '20 minutes',dual_track)
  on conflict(call_id) do update set stereo=excluded.stereo,delivery_id=excluded.delivery_id,lease_expires_at=excluded.lease_expires_at;
  update public.coaching_audio_waiting set sent_until=now()+interval '20 minutes' where call_id=p_call;
  if not dual_track and cap.pace_until>now() and cap.rpd is not null then
    update public.coaching_audio_capacity set
      paused_until=now()+make_interval(secs=>ceil(86400.0/cap.rpd)+1)
      where singleton;
  end if;
  return 'claimed';
end $$;

create or replace function public.take_audio_queue()
returns table(call_id uuid,organization_id uuid,user_id uuid,audio_path text)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare cap public.coaching_audio_capacity; capacity int; dual_track boolean;
begin
  select * into cap from public.coaching_audio_capacity where singleton for update;

  delete from public.coaching_audio_waiting w where exists(select from public.call_transcripts t where t.call_id=w.call_id)
    or exists(select from public.calls c where c.id=w.call_id and (c.metadata->>'coaching_stage' in ('failed','analyzed','analysis_failed') or c.excluded_from_metrics));
  foreach dual_track in array array[false,true] loop
  if (case when dual_track then cap.stereo_pause else cap.paused_until end)>now() then continue; end if;
  capacity:=(case when dual_track then 2 when cap.failures>0 or cap.pace_until>now() then 1 else cap.slots end)
    -(select count(*) from public.coaching_transcription_claims where lease_expires_at>now() and stereo=dual_track)
    -(select count(*) from public.coaching_audio_waiting w where w.stereo=dual_track and w.sent_until>now() and not exists
      (select from public.coaching_transcription_claims l where l.call_id=w.call_id and l.lease_expires_at>now()));
  if capacity<=0 then continue; end if;
  return query with selected as (
    select w.call_id from public.coaching_audio_waiting w
    where w.stereo=dual_track and due_at<=now() and (sent_until is null or sent_until<=now())
      and not exists(select from public.coaching_transcription_claims l where l.call_id=w.call_id and l.lease_expires_at>now())
    order by w.queued_at,w.call_id limit capacity for update skip locked
  ), sent as (
    update public.coaching_audio_waiting w set sent_until=now()+interval '2 minutes'
    from selected s where s.call_id=w.call_id returning w.call_id
  ) select c.id,c.organization_id,c.user_id,c.metadata->>'audio_path' from public.calls c join sent s on s.call_id=c.id;
  end loop;
end $$;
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
 end if;
 if exists(select from public.coaching_audio_waiting w cross join public.coaching_audio_capacity a
   where w.due_at<=now() and coalesce(w.sent_until,'-infinity')<=now()
    and (case when w.stereo then a.stereo_pause else a.paused_until end)<=now()
    and (select count(*) from public.coaching_transcription_claims l where l.lease_expires_at>now() and l.stereo=w.stereo)
      <case when w.stereo then 2 when a.failures>0 or a.pace_until>now() then 1 else a.slots end)
 then perform bylda_cron.dispatch(project_url,'coaching-audio-drain'); end if;
end $$;
notify pgrst,'reload schema';
