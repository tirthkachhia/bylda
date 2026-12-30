-- Retry-After determines the first probe. Once the provider reports its
-- actual requests/day ceiling, space subsequent starts across that budget.
-- Do not apply a guessed limit to outages, minute limits or billing errors.
alter table public.coaching_audio_capacity add column rpd integer check(rpd>0),
  add column pace_until timestamptz not null default '-infinity';

create function public.audio_backoff_budget(p_call uuid,p_delivery text,p_reason text,p_seconds int,p_daily int)
returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare n int; delay_seconds int;
begin
  if p_reason not in ('quota','rate_limit','upstream','transport','access','window') then return false; end if;
  perform 1 from public.coaching_audio_capacity where singleton for update;
  if not exists(select from public.coaching_transcription_claims where call_id=p_call and delivery_id=p_delivery and lease_expires_at>now()) then return false; end if;
  insert into public.coaching_audio_waiting(call_id,failures,reason) values(p_call,1,p_reason)
  on conflict(call_id) do update set failures=coaching_audio_waiting.failures+1,reason=p_reason,sent_until=null returning failures into n;
  delay_seconds:=case when p_reason='window' then 45
    when p_reason in ('quota','access') then 3600
    else greatest(60*2^least(n-1,5),least(86400,coalesce(p_seconds,0)))::int end;
  if p_reason<>'window' then
    update public.coaching_audio_capacity set failures=failures+1,reason=p_reason,
      paused_until=greatest(paused_until,now()+make_interval(secs=>delay_seconds))
    where singleton;
  end if;
  if p_reason='rate_limit' and p_daily between 1 and 100000000 then
    update public.coaching_audio_capacity set rpd=p_daily,pace_until=now()+interval '24 hours' where singleton;
  end if;
  -- Service-side congestion is not a permanent recording failure.
  if n>=8 and p_reason not in ('window','rate_limit') then
    delete from public.coaching_audio_waiting where call_id=p_call;
    return false;
  end if;
  update public.coaching_audio_waiting set due_at=now()+make_interval(secs=>delay_seconds+floor(random()*8)::int) where call_id=p_call;
  update public.calls set metadata=metadata||jsonb_build_object('coaching_stage','queued','transcription_status','queued',
    'coaching_updated_at',now(),'coaching_error',null) where id=p_call;
  return true;
end $$;

revoke all on function public.audio_backoff_budget(uuid,text,text,int,int) from public,anon,authenticated;
grant execute on function public.audio_backoff_budget(uuid,text,text,int,int) to service_role;
-- Old deployments still call the four-argument signature.
create or replace function public.audio_backoff(p_call uuid,p_delivery text,p_reason text,p_seconds int)
returns boolean language sql security definer set search_path=pg_catalog,public as $$
  select public.audio_backoff_budget(p_call,p_delivery,p_reason,p_seconds,null);
$$;
create or replace function public.claim_coaching_transcription(p_call uuid,p_org uuid,p_user uuid,p_path text,p_delivery text)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare target public.calls%rowtype; cap public.coaching_audio_capacity; active text;
begin
  select * into cap from public.coaching_audio_capacity where singleton for update;
  select * into target from public.calls where id=p_call for update;
  if not found or target.organization_id is distinct from p_org or target.user_id is distinct from p_user
    or target.metadata->>'audio_path' is distinct from p_path then raise exception 'Invalid transcription source'; end if;
  if exists(select 1 from public.call_insights where call_id=p_call) then return 'complete'; end if;
  if exists(select 1 from public.call_transcripts where call_id=p_call) then return 'saved'; end if;
  select delivery_id into active from public.coaching_transcription_claims where call_id=p_call and lease_expires_at>now();
  if active is not null and active<>p_delivery then return 'busy'; end if;
  if cap.paused_until>now() or exists(select from public.coaching_audio_waiting where call_id=p_call and due_at>now())
    or (active is null and (select count(*) from public.coaching_transcription_claims where lease_expires_at>now())>=case when cap.failures>0 then 1 else cap.slots end) then
    insert into public.coaching_audio_waiting(call_id) values(p_call)
      on conflict(call_id) do update set sent_until=null;
    return 'busy';
  end if;
  insert into public.coaching_transcription_claims(call_id,delivery_id,lease_expires_at)
  values(p_call,p_delivery,now()+interval '20 minutes')
  on conflict(call_id) do update set delivery_id=excluded.delivery_id,lease_expires_at=excluded.lease_expires_at;
  update public.coaching_audio_waiting set sent_until=now()+interval '20 minutes' where call_id=p_call;
  if cap.pace_until>now() and cap.rpd is not null then
    update public.coaching_audio_capacity set
      paused_until=now()+make_interval(secs=>ceil(86400.0/cap.rpd)+1)
      where singleton;
  end if;
  return 'claimed';
end $$;

create or replace function public.take_audio_queue()
returns table(call_id uuid,organization_id uuid,user_id uuid,audio_path text)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare cap public.coaching_audio_capacity; capacity int;
begin
  select * into cap from public.coaching_audio_capacity where singleton for update;
  if cap.paused_until>now() then return; end if;
  delete from public.coaching_audio_waiting w where exists(select from public.call_transcripts t where t.call_id=w.call_id)
    or exists(select from public.calls c where c.id=w.call_id and (c.metadata->>'coaching_stage' in ('failed','analyzed','analysis_failed') or c.excluded_from_metrics));
  capacity:=least(cap.slots,case when cap.failures>0 or cap.pace_until>now() then 1 else cap.slots end)
    -(select count(*) from public.coaching_transcription_claims where lease_expires_at>now())
    -(select count(*) from public.coaching_audio_waiting w where w.sent_until>now() and not exists
      (select from public.coaching_transcription_claims l where l.call_id=w.call_id and l.lease_expires_at>now()));
  if capacity<=0 then return; end if;
  return query with selected as (
    select w.call_id from public.coaching_audio_waiting w
    where due_at<=now() and (sent_until is null or sent_until<=now())
      and not exists(select from public.coaching_transcription_claims l where l.call_id=w.call_id and l.lease_expires_at>now())
    order by w.queued_at,w.call_id limit capacity for update skip locked
  ), sent as (
    update public.coaching_audio_waiting w set sent_until=now()+interval '2 minutes'
    from selected s where s.call_id=w.call_id returning w.call_id
  ) select c.id,c.organization_id,c.user_id,c.metadata->>'audio_path' from public.calls c join sent s on s.call_id=c.id;
end $$;
-- Each project must schedule against its own URL. The single-use ticket
-- dispatcher validates the host and never puts the service key into pg_net.
create or replace function bylda_cron.configure_audio(project_url text)
returns void language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if project_url is null or project_url !~ '^https://[a-z0-9]{20}[.]supabase[.]co$' then
   raise exception 'Expected a Supabase project URL';
 end if;
 perform cron.schedule('bylda-audio-drain','15 seconds',format('select bylda_cron.drain_audio(%L);',project_url));
end $$;
revoke all on function bylda_cron.configure_audio(text) from public,anon,authenticated,service_role;
do $$
declare project_url text:=nullif(current_setting('app.settings.supabase_url',true),'');
begin
 if project_url is not null and to_regnamespace('cron') is not null then
   perform bylda_cron.configure_audio(project_url);
 end if;
end $$;
notify pgrst,'reload schema';
