-- Only return titles for rows that remain visible through own_authorized_ask_history.
-- A legacy scope is one conversation. New conversations have a UUID suffix.
create or replace function public.coaching_ask_threads(p_org uuid)
returns table(scope_key text, title text, updated_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select first_question.scope_key, first_question.title, first_question.updated_at
  from (
    select distinct on (h.scope_key)
      h.scope_key, case when h.snapshot->>'branched' = 'true' then 'Branch · ' else '' end
        || left(h.question, 100) as title,
      max(h.created_at) over (partition by h.scope_key) as updated_at
    from public.coaching_ask_history h
    where h.organization_id = p_org and h.user_id = (select auth.uid())
    order by h.scope_key, h.created_at, h.id
  ) first_question
  order by updated_at desc, scope_key;
$$;
revoke all on function public.coaching_ask_threads(uuid) from public, anon;
grant execute on function public.coaching_ask_threads(uuid) to authenticated;

-- Look beyond the recent sample for specific topics. Rank only the newest
-- authorized version per call. Return IDs, never the underlying transcript.
create or replace function public.coaching_ask_matches(p_org uuid,p_rep uuid,p_terms text[])
returns table(run_id uuid, run_kind text)
language sql stable security invoker set search_path = ''
as $$
  with tokens as (
    select distinct lower(t) as term from unnest(p_terms[1:6]) t
    where char_length(t) between 4 and 48 and t ~ '^[[:alnum:]]+$'
  ), available as (
    select id,call_id,started_at,source_snapshot,'canonical' as kind
    from public.coaching_canonical_runs where organization_id=p_org and (p_rep is null or rep_id=p_rep)
    union all
    select id,call_id,started_at,source_snapshot,'behavior'
    from public.coaching_analysis_runs where organization_id=p_org and (p_rep is null or rep_id=p_rep)
  ), latest as (
    select distinct on (call_id) * from available
    order by call_id,started_at desc,kind desc,id desc
  ), ranked as (
    select id,kind,started_at,
      (select count(*) from tokens where strpos(lower(coalesce(
         nullif(source_snapshot->>'transcript_text',''),
         jsonb_path_query_array(source_snapshot,'$.resolved_turns[*].text')::text ||
         jsonb_path_query_array(source_snapshot,'$.structured_turns[*].text')::text
      )),term)>0) as score from latest
  )
  select id,kind from ranked where score>0 order by score desc, started_at desc,id desc limit 8;
$$;
revoke all on function public.coaching_ask_matches(uuid,uuid,text[]) from public,anon;
grant execute on function public.coaching_ask_matches(uuid,uuid,text[]) to authenticated;
