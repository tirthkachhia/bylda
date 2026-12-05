create function public.invalidate_coaching_canonical_source() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update coaching_canonical_jobs set status='failed',lease_token=null,lease_expires_at=null,error_message='The transcript or representative changed. Analyze the current saved source.',updated_at=now()
 where call_id=case when tg_table_name='calls' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'call_id')::uuid end;
 return new;
end $$;
create trigger canonical_new_transcript after insert on public.call_transcripts for each row execute function public.invalidate_coaching_canonical_source();
create trigger canonical_transcript_changed after update of transcript_text,structured_turns on public.call_transcripts for each row
when(old.transcript_text is distinct from new.transcript_text or old.structured_turns is distinct from new.structured_turns) execute function public.invalidate_coaching_canonical_source();
create trigger canonical_representative_changed after update of rep_id on public.calls for each row when(old.rep_id is distinct from new.rep_id) execute function public.invalidate_coaching_canonical_source();

create or replace function public.evaluate_coaching_monitors() returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.coaching_behavior_monitors; sample jsonb; new_state text; watched_state text; sent integer=0; inserted integer; authorized boolean;
begin
 for m in select * from coaching_behavior_monitors where enabled order by coalesce(last_checked_at,created_at),id limit 100 for update skip locked loop
  select public.is_org_member(m.organization_id,m.user_id) and not exists(select 1 from unnest(m.participant_ids) r where not exists(
   select 1 from reps p where p.id=r and p.organization_id=m.organization_id and (p.user_id=m.user_id or exists(select 1 from organization_members om where om.organization_id=m.organization_id and om.user_id=m.user_id and om.role::text in ('owner','admin')) or
   exists(select 1 from organization_members om where om.organization_id=m.organization_id and om.user_id=m.user_id and om.role::text='manager' and ((p.created_by=m.user_id and not exists(select 1 from coaching_teams t where t.organization_id=m.organization_id and t.manager_id is not null and p.id=any(t.rep_ids))) or exists(select 1 from coaching_teams t where t.organization_id=m.organization_id and t.manager_id=m.user_id and p.id=any(t.rep_ids))))))) into authorized;
  if not authorized then update coaching_behavior_monitors set enabled=false,last_checked_at=now() where id=m.id; continue; end if;
  sample=measure_coaching_behavior(m.definition_id,m.participant_ids,now()-m.window_days*interval '1 day',now());
  if coalesce((sample->>'sampleAdequate')::boolean,(sample->>'rateAvailable')::boolean,false) and (sample->>'eligible')::numeric>0 then
   select case when source_family='canonical' and behavior_key='premature' then 'above' else 'below' end into watched_state from coaching_behavior_definitions where id=m.definition_id;
   new_state=case when (sample->>'observed')::numeric/(sample->>'eligible')::numeric<m.threshold then 'below' else 'above' end;
   if new_state=watched_state and m.last_state<>watched_state then
    insert into notifications(user_id,organization_id,type,message) values(m.user_id,m.organization_id,'coaching_monitor',
     'A monitored source sample crossed '||watched_state||' your watch level. Review its current evidence and limitations in Intelligence.');
    get diagnostics inserted=row_count;sent=sent+inserted;
   end if;
   update coaching_behavior_monitors set last_state=new_state,last_crossed_at=case when new_state<>m.last_state then now() else last_crossed_at end,last_checked_at=now() where id=m.id;
  else update coaching_behavior_monitors set last_checked_at=now() where id=m.id;
  end if;
 end loop;
 return sent;
end $$;
revoke all on function public.evaluate_coaching_monitors() from public,anon,authenticated;
grant execute on function public.evaluate_coaching_monitors() to service_role;
