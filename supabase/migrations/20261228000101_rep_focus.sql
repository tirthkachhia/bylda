begin;
-- Mirror the speaker aliases used by turnsFromSegments. An edited legacy
-- speaker assignment must invalidate old counts even if flat text is unchanged.
create function public.coaching_rep_segments(segments jsonb)
returns jsonb language sql immutable set search_path=pg_catalog,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('text',phrase,'speaker',
    case when who in ('rep','agent','close-user') then 'rep'
         when who in ('customer','buyer','contact') then 'customer' else 'unknown' end
  ) order by seq),'[]'::jsonb)
  from (
    select seq,trim(coalesce(t->>'text',t->>'transcript')) phrase,
      lower(coalesce(nullif(t->>'speaker_side',''),nullif(t->>'role',''),t->>'speaker')) who
    from jsonb_array_elements(case when jsonb_typeof(segments)='array' then segments else '[]' end)
      with ordinality as a(t,seq)
  ) s where phrase<>''
$$;
revoke all on function public.coaching_rep_segments(jsonb) from public,anon,authenticated;

-- A legacy import can retain labelled text after role corrections or
-- segment deletion. Recreate the ordered speaker and text projection of
-- sourceTurns, including unknown lines. Labels alone do not prove a match.
create function public.coaching_rep_lines(transcript text)
returns jsonb language sql immutable set search_path=pg_catalog,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'speaker',case when role in ('rep','agent') then 'rep'
                   when role in ('buyer','customer') then 'customer' else 'unknown' end,
    'text',phrase
  ) order by seq),'[]'::jsonb)
  from (
    select seq,lower(substring(trimmed from '(?i)^(rep|agent|buyer|customer|unknown):')) role,
      regexp_replace(trimmed,'^(rep|agent|buyer|customer|unknown):[[:space:]]*','','i') phrase
    from (
      select seq,regexp_replace(line,'^[[:space:]]+|[[:space:]]+$','','g') trimmed
      from regexp_split_to_table(transcript,E'\\n+') with ordinality as f(line,seq)
      where line<>''
    ) lines
  ) parsed
$$;
revoke all on function public.coaching_rep_lines(text) from public,anon,authenticated;

-- Keep buyer language inside Postgres. Check the whole call, including turns
-- that did not produce observations. Do not treat a standalone "no" as DNC.
create function public.coaching_rep_stop_contact(flags jsonb, disposition text, turns jsonb, transcript text)
returns boolean language sql immutable set search_path=pg_catalog,pg_temp as $$
  select coalesce(replace(lower(trim(disposition)),'-',' ') in
    ('dnc','do not call','do_not_call','opted out','opted_out','opt_out','opt out','do not contact','do_not_contact'),false)
    or exists(select 1 from jsonb_each_text(case when jsonb_typeof(flags)='object' then flags else '{}' end) f
      where f.key in ('do_not_call','do_not_contact','opt_out','opted_out','dnc') and lower(f.value) in ('true','1','yes'))
    or exists (
      select 1 from (
        select t->>'text' phrase
        from jsonb_array_elements(case when jsonb_typeof(turns)='array' then turns else '[]' end) t
        where lower(coalesce(t->>'speaker','unknown')) not in ('rep','agent','close-user')
        union all
        select line from regexp_split_to_table(coalesce(transcript,''), E'\n') line
        where line !~* '^[[:space:]]*(rep|agent):'
      ) words
      where regexp_replace(regexp_replace(translate(lower(phrase),'’‐‑–-','''    '),'[[:space:]]+',' ','g'),
        '\m(i|we) (don''t|do not) call (it|payroll|our payroll|my payroll) in\M',' ','g') ~
        '\m(unsubscribe|dnc list|opt[ -]?out|leave me alone|not interested|please hang up|we(''ll| will) pass|no thanks|no thank you|take (me|us|my number) off|remove (me|us|my number)|no more (phone )?(calls|texts|messages|emails)|do not (ever )?(call|contact|text|email|message|reach out)|don''t (ever )?(call|contact|text|email|message|reach out)|stop (calling|contacting|texting|emailing|messaging|reaching out)|never (call|contact) (me|us))\M'
    )
$$;
revoke all on function public.coaching_rep_stop_contact(jsonb,text,jsonb,text) from public,anon,authenticated;

-- Only counts and relative order cross the database boundary. Run selection,
-- dispute state and current call identity share a single statement snapshot.
create function public.coaching_rep_history(p_org uuid,p_rep uuid,p_call uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
with target as materialized (
  select c.started_at
  from public.calls c join public.reps p on p.id=c.rep_id and p.organization_id=c.organization_id
  cross join lateral (
    select t.structured_turns,t.transcript_text,t.speaker_segments from public.call_transcripts t
    where t.call_id=c.id and t.organization_id=c.organization_id
    order by t.created_at desc,t.id desc limit 1
  ) src
  where c.id=p_call and c.organization_id=p_org and c.rep_id=p_rep
    and c.status='completed' and p.status='active' and not p.excluded_from_metrics and not c.excluded_from_metrics
    and isfinite(c.started_at) and c.started_at<=now() and nullif(trim(src.transcript_text),'') is not null
    and coalesce((select v.context->>'enabled' from public.sales_context_versions v
      where v.organization_id=p_org order by v.version desc limit 1),'true')='true'
    and not public.coaching_rep_stop_contact(c.metadata,c.disposition,src.structured_turns,src.transcript_text)
    and not public.coaching_rep_stop_contact('{}',null,public.coaching_rep_segments(src.speaker_segments),'')
), prior as materialized (
  select c.id,c.started_at,c.metadata,c.disposition,
    row_number() over(order by c.started_at desc,c.id desc) as position
  from target t join public.calls c on c.organization_id=p_org and c.rep_id=p_rep
    and c.id<>p_call and c.started_at<t.started_at and c.started_at>=t.started_at-interval '60 days'
  where c.status='completed' and not c.excluded_from_metrics
  order by c.started_at desc,c.id desc limit 50
), verified as materialized (
  select p.position,p.id,v.run_id,r.source_snapshot->'resolved_turns' turns
  from public.coaching_verified_runs(p_org,array(select id from prior)) v
  join prior p on p.id=v.call_id and p.started_at=v.occurred
  join public.coaching_canonical_runs r on r.id=v.run_id and r.organization_id=p_org
    and r.rep_id=p_rep and r.call_id=p.id
  join public.call_transcripts t on t.id=r.transcript_id and t.organization_id=p_org and t.call_id=p.id
  where (case
    when jsonb_typeof(t.structured_turns)='array' and t.structured_turns<>'[]'::jsonb
      then public.coaching_rep_segments(t.structured_turns)=public.coaching_rep_segments(r.source_snapshot->'resolved_turns')
    -- Without segments, sourceTurns can only derive roles from labelled lines.
    -- Never carry old speaker assignments forward from a now unlabelled source.
    when t.speaker_segments is null or t.speaker_segments in ('null'::jsonb,'[]'::jsonb)
      then public.coaching_rep_lines(t.transcript_text)=public.coaching_rep_segments(r.source_snapshot->'resolved_turns')
    else public.coaching_rep_segments(t.speaker_segments)=public.coaching_rep_segments(r.source_snapshot->'resolved_turns')
  end)
    and not public.coaching_rep_stop_contact('{}',null,public.coaching_rep_segments(t.speaker_segments),'')
    and v.review='complete' and jsonb_typeof(r.source_snapshot->'resolved_turns')='array'
    and not public.coaching_rep_stop_contact(p.metadata,p.disposition,
      r.source_snapshot->'resolved_turns',r.source_snapshot->>'transcript_text')
    and not exists (
      select 1 from public.coaching_canonical_observations o
      join public.coaching_canonical_disputes d on d.event_id=o.id and d.organization_id=p_org
      where o.run_id=v.run_id and d.status in ('open','rejected')
    )
), counts as (
  select v.position,e.behavior_key skill,count(*) filter(where not e.observed) missed,count(*) opportunities
  from verified v join public.coaching_canonical_observations e
    on e.run_id=v.run_id and e.call_id=v.id and e.rep_id=p_rep and e.organization_id=p_org
  where e.behavior_key in ('discovery','clarification','listening','next-step')
    and e.confidence in ('medium','high') and e.observed is not null
    and e.anchor>=0 and v.turns->e.anchor->>'turn_id'=e.anchor::text
    and e.anchor::text in (e.evidence#>>'{rep,0,turn_id}',e.evidence#>>'{buyer,0,turn_id}')
    and e.evidence#>>'{rep,0,speaker}'='rep' and e.evidence#>>'{buyer,0,speaker}'='customer'
    and nullif(trim(e.evidence#>>'{rep,0,text}'),'') is not null
    and nullif(trim(e.evidence#>>'{buyer,0,text}'),'') is not null
    and v.turns @> jsonb_build_array(e.evidence#>'{rep,0}',e.evidence#>'{buyer,0}')
  group by v.position,e.behavior_key
)
select coalesce(jsonb_agg(to_jsonb(x) order by x.position,x.skill),'[]'::jsonb) from counts x
$$;
revoke all on function public.coaching_rep_history(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.coaching_rep_history(uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
