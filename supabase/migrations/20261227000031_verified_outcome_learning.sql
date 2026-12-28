-- Internal point-in-time examples. Call dispositions, manual notes and meeting status
-- are deliberately absent: only the linked provider opportunity supplies a label.
create function public.coaching_outcome_examples(
  p_org uuid, p_rep uuid, p_version integer, p_from timestamptz,
  p_until timestamptz, p_known_before timestamptz, p_exclude_buyer uuid
) returns table(buyer_id uuid, skill text, performed boolean, won boolean)
language sql stable security invoker set search_path=pg_catalog,public as $$
  with scoped as materialized (
    select c.id, c.contact_id, c.started_at, c.created_at, c.provider, c.metadata,
           link.lead_id, link.provider as crm, link.external_id, link.linked_at
    from public.sales_context_versions v
    join public.reps rep on rep.organization_id=v.organization_id and rep.id=p_rep
      and not rep.excluded_from_metrics
    join public.calls c on c.organization_id=v.organization_id and c.rep_id=rep.id
      and not c.excluded_from_metrics and c.started_at>=greatest(p_from,v.created_at)
      and c.started_at<p_until and c.created_at<p_known_before
      and c.contact_id is not null and c.contact_id is distinct from p_exclude_buyer
    join public.contacts buyer on buyer.id=c.contact_id and buyer.org_id=c.organization_id
    join public.coaching_sales_links link on link.organization_id=v.organization_id
      and link.call_id=c.id and link.rep_id=c.rep_id and link.buyer_at_link=c.contact_id
      and link.linked_by is not null and link.linked_at>=greatest(c.started_at,c.created_at)
      and link.linked_at<p_known_before and link.removed_at is null
    join public.leads lead on lead.id=link.lead_id and lead.organization_id=v.organization_id
      and lead.external_source=link.provider and lead.external_id=link.external_id
      and lead.contact_id=c.contact_id
    where v.organization_id=p_org and v.version=p_version and v.context->'enabled'='true'::jsonb
      and not exists (
        select from public.sales_context_versions later where later.organization_id=p_org
          and later.version>v.version and later.created_at<=c.started_at
      )
  ), labels as materialized (
    select c.*, f.status, f.closed_earliest
    from scoped c
    cross join lateral (
      -- Select the latest available state before checking terminal status.
      -- A reopened, abandoned or conflicted opportunity cannot fall back to a win.
      select f.*,
        coalesce(f.status_at, f.close_day::timestamp at time zone 'UTC') closed_earliest,
        coalesce(f.status_at, (f.close_day+1)::timestamp at time zone 'UTC') closed_latest
      from public.coaching_sales_facts f
      where f.organization_id=p_org and f.lead_id=c.lead_id and f.provider=c.crm
        and f.external_id=c.external_id and f.changed_at<p_known_before
        and f.recorded_at<p_known_before
        and (f.inventory_checked_at is null or f.inventory_checked_at<p_known_before)
      order by f.changed_at desc limit 1
    ) f
    where f.status in ('won','lost')
      and isfinite(f.closed_earliest) and isfinite(f.closed_latest)
      and f.closed_earliest>greatest(c.started_at,c.created_at)
      and f.closed_latest<p_known_before
      and f.changed_at>=f.closed_earliest and f.recorded_at>=f.closed_earliest
      and (f.status_at is null or f.close_day is null
        or (f.status_at at time zone 'UTC')::date=f.close_day)
      and (c.crm<>'gohighlevel' or (f.inventory_present is true and f.inventory_checked_at is not null
        and f.inventory_checked_at>=f.closed_earliest and public.coaching_ghl_buyer_matches(
          p_org,c.contact_id,c.provider,c.metadata,f.inventory_location,f.provider_buyer
        )))
  ), reviewed as materialized (
    select c.id,c.contact_id,c.status,r.id run_id
    from labels c
    cross join lateral (
      -- A transcript revision already known at the cutoff invalidates the
      -- previous review. Do not use a review written after the possible close.
      select t.id,t.transcript_text,t.structured_turns,t.speaker_segments,t.created_at
      from public.call_transcripts t where t.organization_id=p_org and t.call_id=c.id
        and t.created_at<p_known_before
      order by t.created_at desc,t.id desc limit 1
    ) t
    cross join lateral (
      select r.id,r.coverage,r.source_snapshot
      from public.coaching_canonical_runs r where r.organization_id=p_org and r.rep_id=p_rep
        and r.call_id=c.id and r.transcript_id=t.id and r.rule_version='canonical-v1'
        and r.completed_at>=greatest(r.started_at,t.created_at,c.started_at)
        and r.completed_at<c.closed_earliest
        and r.source_snapshot->>'transcript_text'=t.transcript_text
        and coalesce(r.source_snapshot->'structured_turns','null'::jsonb)
          =coalesce(t.structured_turns,'null'::jsonb)
        -- A legacy review can depend on independently edited speaker segments.
        -- Matching text and null/empty structured turns does not verify them.
        and (
          case when jsonb_typeof(t.structured_turns)='array'
            then jsonb_array_length(t.structured_turns)>0 else false end
          or (r.source_snapshot ? 'speaker_segments' and r.source_snapshot->'speaker_segments'=t.speaker_segments
            and case when jsonb_typeof(t.speaker_segments)='array'
              then jsonb_array_length(t.speaker_segments)>0 else false end)
        )
      order by r.completed_at desc,r.id desc limit 1
    ) r
    where r.coverage->'complete'='true'::jsonb
      and r.coverage->'withheld'='0'::jsonb
      and r.source_snapshot->'sales_context_version'=to_jsonb(p_version)
  )
  select r.contact_id,e.behavior_key,bool_and(e.observed),r.status='won'
  from reviewed r
  join public.coaching_canonical_observations e on e.organization_id=p_org
    and e.rep_id=p_rep and e.run_id=r.run_id and e.call_id=r.id
    and e.behavior_key in ('discovery','clarification','listening','next-step')
  group by r.id,r.contact_id,r.status,e.behavior_key
  -- One vote per linked deal and skill. Mixed or disputed evidence cannot be
  -- made eligible by dropping only the unfavorable observations.
  having bool_and(e.observed)=bool_or(e.observed) and bool_and(e.confidence='high')
    and not bool_or(exists (
      select from public.coaching_canonical_disputes d where d.organization_id=p_org
        and d.event_id=e.id and d.created_at<p_known_before
        and (d.status<>'upheld' or d.resolved_at is null or d.resolved_at>=p_known_before)
    ));
$$;
revoke all on function public.coaching_outcome_examples(uuid,uuid,integer,timestamptz,timestamptz,timestamptz,uuid)
  from public,anon,authenticated,service_role;

create function public.coaching_outcome_signal(
  p_org uuid, p_rep uuid, p_call uuid, p_version integer
) returns jsonb
language sql stable security definer set search_path=pg_catalog,public as $$
  with target as (
    select c.started_at,c.contact_id
    from public.calls c join public.reps rep on rep.organization_id=p_org and rep.id=c.rep_id
      and not rep.excluded_from_metrics
    join public.sales_context_versions v on v.organization_id=p_org and v.version=p_version
      and v.created_at<=c.started_at and v.context->'enabled'='true'::jsonb
    where c.id=p_call and c.organization_id=p_org and c.rep_id=p_rep and not c.excluded_from_metrics
      and c.started_at<=now() and c.contact_id is not null
      and exists(select from public.contacts buyer where buyer.id=c.contact_id and buyer.org_id=p_org)
      and not exists (
        select from public.sales_context_versions later where later.organization_id=p_org
          and later.version>v.version
      )
  ), counts as (
    select e.skill,count(*) filter(where performed and won) wins,
      count(*) filter(where performed) total,
      count(*) filter(where not performed and won) comparison_wins,
      count(*) filter(where not performed) comparison_total
    from target t cross join lateral public.coaching_outcome_examples(
      p_org,p_rep,p_version,t.started_at-interval '180 days',t.started_at,t.started_at,t.contact_id
    ) e group by e.skill
  ), ranked as (
    select *,wins::numeric/nullif(total,0)-comparison_wins::numeric/nullif(comparison_total,0) gap
    from counts where total>=12 and comparison_total>=12
      and wins+comparison_wins>=3 and total+comparison_total-wins-comparison_wins>=3
  )
  select jsonb_build_object('skill',skill,'wins',wins,'total',total,
    'comparisonWins',comparison_wins,'comparisonTotal',comparison_total)
  from ranked where gap>=0.15 order by gap desc,least(total,comparison_total) desc,skill limit 1;
$$;
revoke all on function public.coaching_outcome_signal(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.coaching_outcome_signal(uuid,uuid,uuid,integer) to service_role;

-- Chronological evaluation of the two observed rates vs a pooled historical
-- rate. This scores future held-out calls, never a coaching intervention.
create function public.coaching_outcome_evaluation(
  p_org uuid, p_rep uuid, p_version integer, p_split timestamptz, p_as_of timestamptz
) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if p_split is null or p_as_of is null or not isfinite(p_split) or not isfinite(p_as_of)
    or p_split>=p_as_of or p_as_of>now() or p_as_of-p_split>interval '180 days'
    or p_version is null or p_version<1
  then raise exception 'Choose a historical evaluation window of up to 180 days' using errcode='22023'; end if;
  if not exists(select from public.reps r where r.organization_id=p_org and r.id=p_rep and not r.excluded_from_metrics)
    or not exists(select from public.sales_context_versions v where v.organization_id=p_org
      and v.version=p_version and v.context->'enabled'='true'::jsonb)
  then return null; end if;

  return (
    with training as materialized (
      select * from public.coaching_outcome_examples(
        p_org,p_rep,p_version,p_split-interval '180 days',p_split,p_split,null)
    ), validation as materialized (
      select e.* from public.coaching_outcome_examples(
        p_org,p_rep,p_version,p_split,p_as_of,p_as_of,null) e
      where not exists(select from training t where t.buyer_id=e.buyer_id)
    ), trained as (
      select skill,count(*) n,count(*) filter(where won) wins,
        count(*) filter(where performed) yes_n, count(*) filter(where performed and won) yes_wins,
        count(*) filter(where not performed) no_n, count(*) filter(where not performed and won) no_wins
      from training group by skill
    ), probabilities as (
      select *, (yes_wins+1)::numeric/(yes_n+2) yes_rate,
        (no_wins+1)::numeric/(no_n+2) no_rate,(wins+1)::numeric/(n+2) pooled,
        yes_wins::numeric/nullif(yes_n,0)-no_wins::numeric/nullif(no_n,0) gap
      from trained
    ), selected as (
      select skill from probabilities
      where yes_n>=12 and no_n>=12 and wins>=3 and n-wins>=3 and gap>=0.15
      order by gap desc,least(yes_n,no_n) desc,skill limit 1
    ), scored as (
      select p.skill,count(*) n,count(*) filter(where v.won) wins,
        round(avg(power((case when v.performed then p.yes_rate else p.no_rate end)-v.won::int,2)),6) behavior_brier,
        round(avg(power(p.pooled-v.won::int,2)),6) pooled_brier
      from probabilities p join validation v using(skill)
      where p.yes_n>=12 and p.no_n>=12 and p.wins>=3 and p.n-p.wins>=3
      group by p.skill
    ), validated as (
      select skill,count(*) n,count(*) filter(where won) wins from validation group by skill
    ), report_rows as (
      select k.ordinality,jsonb_build_object('skill',k.skill,
        'trainingTotal',coalesce(t.n,0),'trainingPerformed',coalesce(t.yes_n,0),
        'trainingComparison',coalesce(t.no_n,0),'holdoutTotal',coalesce(v.n,0),
        'holdoutScored',coalesce(s.n,0),'holdoutWins',coalesce(v.wins,0),
        'behaviorBrier',s.behavior_brier,'pooledBrier',s.pooled_brier,
        'state',case when coalesce(t.yes_n,0)<12 or coalesce(t.no_n,0)<12 or t.wins<3 or t.n-t.wins<3
          then 'insufficient_training' when s.n is null then 'no_holdout' else 'scored' end
      ) row
      from unnest(array['discovery','clarification','listening','next-step']) with ordinality k(skill,ordinality)
      left join trained t on t.skill=k.skill left join validated v on v.skill=k.skill
      left join scored s on s.skill=k.skill
    )
    select jsonb_build_object('revision','verified-crm-v1','profileVersion',p_version,
      'split',p_split,'asOf',p_as_of,'trainingSelectedSkill',(select skill from selected),
      'rows',jsonb_agg(row order by ordinality))
    from report_rows
  );
end $$;
revoke all on function public.coaching_outcome_evaluation(uuid,uuid,integer,timestamptz,timestamptz)
  from public,anon,authenticated;
grant execute on function public.coaching_outcome_evaluation(uuid,uuid,integer,timestamptz,timestamptz) to service_role;
notify pgrst,'reload schema';
