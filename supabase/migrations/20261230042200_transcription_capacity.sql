-- The Cloudflare queue already acknowledges 'busy'. Persist excess work BEFORE
-- returning busy so backpressure never consumes the delivery retry budget.
create table public.coaching_audio_capacity (
 singleton boolean primary key default true check(singleton),
 slots int not null default 4 check(slots between 1 and 12),
 paused_until timestamptz not null default '-infinity',
 reason text,
 failures int not null default 0
);
insert into public.coaching_audio_capacity(singleton) values(true);
create table public.coaching_audio_waiting (
 call_id uuid primary key references public.calls(id) on delete cascade,
 queued_at timestamptz not null default now(),
 due_at timestamptz not null default now(),
 sent_until timestamptz,
 failures int not null default 0,
 reason text
);
create index coaching_audio_due on public.coaching_audio_waiting(due_at,queued_at);
alter table public.coaching_audio_waiting enable row level security;
alter table public.coaching_audio_capacity enable row level security;
revoke all on public.coaching_audio_waiting,public.coaching_audio_capacity from public,anon,authenticated;
grant all on public.coaching_audio_waiting,public.coaching_audio_capacity to service_role;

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
  return 'claimed';
end $$;

-- Persist only bounded error classes, no provider payloads or access tokens.
create function public.audio_backoff(p_call uuid,p_delivery text,p_reason text,p_seconds int)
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
  if n>=8 and p_reason<>'window' then
    delete from public.coaching_audio_waiting where call_id=p_call;
    return false;
  end if;
  update public.coaching_audio_waiting set due_at=now()+make_interval(secs=>delay_seconds+floor(random()*8)::int) where call_id=p_call;
  update public.calls set metadata=metadata||jsonb_build_object('coaching_stage','queued','transcription_status','queued',
    'coaching_updated_at',now(),'coaching_error',null) where id=p_call;
  return true;
end $$;

create function public.take_audio_queue()
returns table(call_id uuid,organization_id uuid,user_id uuid,audio_path text)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare cap public.coaching_audio_capacity; capacity int;
begin
  select * into cap from public.coaching_audio_capacity where singleton for update;
  if cap.paused_until>now() then return; end if;
  delete from public.coaching_audio_waiting w where exists(select from public.call_transcripts t where t.call_id=w.call_id)
    or exists(select from public.calls c where c.id=w.call_id and (c.metadata->>'coaching_stage' in ('failed','analyzed','analysis_failed') or c.excluded_from_metrics));
  capacity:=least(cap.slots,case when cap.failures>0 then 1 else cap.slots end)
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
revoke all on function public.audio_backoff(uuid,text,text,int),public.take_audio_queue() from public,anon,authenticated;
grant execute on function public.audio_backoff(uuid,text,text,int),public.take_audio_queue() to service_role;

alter table bylda_cron.pending drop constraint pending_slug_check;
alter table bylda_cron.pending add constraint pending_slug_check check(slug in ('sequence-runner','forecast-rollup','cs-health','coaching-audio-drain'));
create function bylda_cron.drain_audio(project_url text)
returns void language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if exists(select from public.coaching_audio_waiting where due_at<=now() and coalesce(sent_until,'-infinity')<=now())
 and exists(select from public.coaching_audio_capacity where paused_until<=now()
   and (select count(*) from public.coaching_transcription_claims where lease_expires_at>now())<slots)
 then perform bylda_cron.dispatch(project_url,'coaching-audio-drain'); end if;
end $$;
revoke all on function bylda_cron.drain_audio(text) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
