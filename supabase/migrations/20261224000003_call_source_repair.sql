-- An admin may fill gaps after checking the source. Never overwrite a known
-- person or time, and never substitute the upload time for the call time.
create function public.complete_coaching_call_source(p_org uuid,p_call uuid,p_rep uuid,p_started_at timestamptz)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.calls;
begin
 if coaching_session_verified() is not true or is_org_admin(p_org,auth.uid()) is not true or
    coaching_can_view_call(p_org,p_call) is not true then raise exception 'Verified workspace admin required' using errcode='42501'; end if;
 select * into strict c from public.calls where organization_id=p_org and id=p_call for update;
 if (p_rep is null and p_started_at is null) or c.excluded_from_metrics
    or (p_rep is not null and c.rep_id is not null)
    or (p_started_at is not null and c.started_at is not null)
 then raise exception 'Only missing values can be filled. Refresh this call.'; end if;
 if p_started_at is not null and (not isfinite(p_started_at) or p_started_at>now() or p_started_at>c.created_at+interval '5 minutes')
 then raise exception 'Check the original time against the import date.'; end if;
 if p_rep is not null and not exists(select from reps where organization_id=p_org and id=p_rep and not excluded_from_metrics and status='active')
 then raise exception 'Select an active rep in this workspace.'; end if;
 if exists(select from coaching_canonical_jobs where organization_id=p_org and call_id=p_call and status in ('processing','queued'))
 then raise exception 'Wait for analysis before correcting the source.'; end if;
 update public.calls set rep_id=coalesce(c.rep_id,p_rep),started_at=coalesce(c.started_at,p_started_at),
 metadata=coalesce(c.metadata,'{}'::jsonb)||jsonb_build_object('source_checked_by',auth.uid(),'source_checked_at',now())||
 case when p_started_at is not null then '{"time_source":"admin_confirmed"}'::jsonb else '{}'::jsonb end
 where id=c.id and organization_id=p_org;
 insert into coaching_audit_log(organization_id,actor_id,entity_type,entity_id,action)
 values(p_org,auth.uid(),'calls',c.id::text,case when p_rep is null then 'confirm_time' when p_started_at is null then 'confirm_rep' else 'confirm_rep_time' end);
end $$;
revoke all on function public.complete_coaching_call_source(uuid,uuid,uuid,timestamptz) from public,anon;
grant execute on function public.complete_coaching_call_source(uuid,uuid,uuid,timestamptz) to authenticated;

-- Keep the run snapshot immutable. Re-evaluate window membership using
-- corrected occurrence time. Historical reviews must recheck event IDs.

create or replace view public.coaching_current_canonical_observations as
with latest as(select distinct on(r.call_id) r.*,coalesce(c.started_at,r.call_occurred_at) verified_time from coaching_canonical_runs r join calls c on c.id=r.call_id and c.organization_id=r.organization_id
 join lateral(select * from call_transcripts where call_id=c.id and organization_id=c.organization_id order by created_at desc,id desc limit 1) t on t.id=r.transcript_id
 where not c.excluded_from_metrics and not exists(select 1 from reps p where p.id=c.rep_id and p.excluded_from_metrics) and r.rule_version='canonical-v1' and r.coverage->>'complete'='true' and r.rep_id is not distinct from c.rep_id
 and t.transcript_text=r.source_snapshot->>'transcript_text' and coalesce(t.structured_turns,'null'::jsonb)=coalesce(r.source_snapshot->'structured_turns','null'::jsonb)
 order by r.call_id,r.completed_at desc,r.id desc)
select e.*,r.verified_time as call_occurred_at,r.rule_version from coaching_canonical_observations e join latest r on r.id=e.run_id
where e.behavior_key<>'premature' and not exists(select 1 from coaching_canonical_disputes d where d.event_id=e.id and d.status='rejected');

notify pgrst,'reload schema';
