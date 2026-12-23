-- Keep the verified review state separate from a subsequent job. Only the
-- server evaluates lease expiry. Keep the existing profile scope checks.
create or replace function public.coaching_canonical_call_profiles(p_org uuid,p_calls uuid[]) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare call uuid; key text; rows jsonb; result jsonb='[]'; sample jsonb; job record;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_calls is null or cardinality(p_calls)>100 then raise exception 'Choose up to 100 conversations'; end if;
 if exists(select 1 from unnest(p_calls) id where not public.coaching_can_view_call(p_org,id)) then raise exception 'Conversation scope is not authorized' using errcode='42501'; end if;
 foreach call in array p_calls loop
  rows='[]';
  foreach key in array array['discovery','clarification','listening','next-step'] loop
   select jsonb_build_object('observed',count(*) filter(where observed),'eligible',count(*),'calls',count(distinct call_id),'rateAvailable',count(*)>0,'eventIds',coalesce(jsonb_agg(id),'[]'),
    'period',jsonb_build_object('start',min(call_occurred_at),'end',max(call_occurred_at),'label','This conversation')) into sample
   from coaching_current_canonical_observations where organization_id=p_org and call_id=call and behavior_key=key;
   rows=rows||jsonb_build_array(jsonb_build_object('behavior',key,'current',sample));
  end loop;
  select status,lease_expires_at into job from coaching_canonical_jobs where organization_id=p_org and call_id=call;
  result=result||jsonb_build_array(jsonb_build_object('callId',call,'rows',rows,'ruleVersion','canonical-v1',
   'reviewState',(select public.coaching_review_state(c) from calls c where c.id=call and c.organization_id=p_org),
   'runId',(select id from coaching_canonical_runs where organization_id=p_org and call_id=call order by completed_at desc,id desc limit 1),
   'status',job.status,
   'jobActive',coalesce(job.status='queued' or (job.status='processing' and job.lease_expires_at>now()),false)));
 end loop;
 return result;
end $$;
notify pgrst, 'reload schema';
