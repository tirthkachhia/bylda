-- One authorized focus, two evidence windows. Never accept a client-supplied roster,
-- source list, score, or model conclusion. The existing projection determines scope.
create or replace function public.coaching_focus_evidence(p_org uuid, p_objective uuid)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  focus jsonb;
  rule public.coaching_behavior_definitions;
  people uuid[];
  windows jsonb := '{}';
  phase text;
  sample jsonb;
  checked jsonb;
  details jsonb;
begin
  if public.coaching_session_verified() is not true
     or public.is_org_member(p_org,auth.uid()) is not true then
    raise exception 'Verified workspace access required' using errcode='42501';
  end if;
  select d.* into rule from public.coaching_objectives o
    join public.coaching_behavior_definitions d on d.id=o.definition_id and d.organization_id=o.organization_id
    where o.organization_id=p_org and o.id=p_objective;
  if not found then return null; end if;
  focus := public.coaching_objective_projection(p_objective);
  if focus is null or rule.source_family <> 'canonical' or rule.behavior_key='premature' then return null; end if;
  if focus->>'status'='completed' and focus->>'scope'='authorized_cohort'
    and jsonb_typeof(focus#>'{result,followUp}')='object' then
    focus := jsonb_set(focus,'{followUp}',focus#>'{result,followUp}');
  end if;
  select array_agg(id::uuid) into people from jsonb_array_elements_text(focus->'participantIds') as t(id);
  if coalesce(cardinality(people),0)=0 or exists (
    select 1 from unnest(people) p where public.coaching_can_view_rep(p_org,p) is not true
  ) then return null; end if;

  foreach phase in array array['baseline','followUp'] loop
    sample := focus->phase;
    if sample is null or sample = 'null'::jsonb then continue; end if;

    -- Recompute the exact historical interval so a reanalysis, exclusion or late
    -- import cannot silently turn a different set of sources into a saved result.
    checked := public.measure_coaching_behavior(rule.id,people,
      (sample#>>'{period,start}')::timestamptz,(sample#>>'{period,end}')::timestamptz);
    if checked->'eventIds' is distinct from sample->'eventIds' then
      windows := windows || jsonb_build_object(phase,jsonb_build_object('state','changed'));
      continue;
    end if;

    with matched as materialized (
      select e.id,e.run_id,e.call_id,e.rep_id,e.call_occurred_at,e.anchor,e.observed,e.evidence,e.explanation,
        coalesce(r.source_snapshot->>'review_protocol','original') as protocol,
        exists(select 1 from public.coaching_canonical_disputes d
          where d.organization_id=p_org and d.event_id=e.id and d.status='open') pending
      from jsonb_array_elements_text(checked->'eventIds') t(event_id)
      join public.coaching_current_canonical_observations e on e.id=t.event_id::uuid
      join public.coaching_canonical_runs r on r.id=e.run_id and r.organization_id=p_org
        and r.call_id=e.call_id and r.rep_id=e.rep_id
      where e.organization_id=p_org and e.rep_id=any(people)
        and e.behavior_key=rule.behavior_key and e.rule_version=rule.source_version
        and public.coaching_can_view_call(p_org,e.call_id)
    ), ordered as (
      select *, row_number() over (order by call_occurred_at desc,call_id desc,anchor desc,id desc) as recency
      from matched
    ), examples as (
      select distinct on (observed) * from ordered where not pending order by observed, recency
    ), outcomes as (
      select distinct on (o.call_id) o.call_id,o.outcome,o.occurred_at
      from public.coaching_recorded_outcomes o join (select distinct call_id from matched) m using(call_id)
      where o.organization_id=p_org and o.verification='manager_recorded'
      order by o.call_id,o.occurred_at desc,o.created_at desc,o.id desc
    )
    select jsonb_build_object(
      'state',case when count(*)=(sample->>'eligible')::int
        and count(*) filter(where observed)=(sample->>'observed')::int
        and count(distinct call_id)=(sample->>'calls')::int then 'current' else 'changed' end,
      'protocols',coalesce(jsonb_agg(distinct protocol),'[]'::jsonb),
      'pending',count(*) filter(where pending),
      'outcomeCalls',(select count(*) from outcomes where outcome<>'unknown'),
      'timeline',coalesce(jsonb_agg(case when pending then null else observed end order by recency desc)
        filter(where recency<=30),'[]'::jsonb),
      'examples',coalesce((select jsonb_agg(jsonb_build_object(
        'id',x.id,'runId',x.run_id,'callId',x.call_id,'repId',x.rep_id,'anchor',x.anchor,
        'at',x.call_occurred_at,'observed',x.observed,'evidence',x.evidence,'explanation',x.explanation,
        'outcome',o.outcome,'recordedAt',o.occurred_at) order by x.observed)
        from examples x left join outcomes o using(call_id)),'[]'::jsonb)
    ) into details from ordered;
    if details->>'state' <> 'current' then details := '{"state":"changed"}'; end if;
    windows := windows || jsonb_build_object(phase,details);
  end loop;
  return jsonb_build_object('id',p_objective,'version',focus->'version','scope',focus->'scope',
    'definition',rule.definition,'behavior',rule.behavior_key,'definitionId',rule.id,
    'baseline',focus->'baseline','followUp',focus->'followUp','windows',windows);
end $$;
revoke all on function public.coaching_focus_evidence(uuid,uuid) from public,anon;
grant execute on function public.coaching_focus_evidence(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
