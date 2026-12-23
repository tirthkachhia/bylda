-- Reuse the authorized review list before its result is paginated. The selected
-- disposition and sort order must not narrow the available choices.
create function public.coaching_review_outcomes(
  p_org uuid, p_since timestamptz, p_until timestamptz, p_rep uuid,
  p_behavior text, p_result text, p_search text
) returns text[] language sql stable security invoker
set search_path = public, pg_temp as $$
  select array(
    select distinct c.disposition::text
    from public.coaching_review_calls(
      p_org, p_since, p_until, p_rep, p_behavior, p_result, p_search, null, 'Newest'
    ) c
    where nullif(trim(c.disposition::text), '') is not null
    order by 1
  )
$$;
revoke all on function public.coaching_review_outcomes(uuid,timestamptz,timestamptz,uuid,text,text,text)
  from public, anon;
grant execute on function public.coaching_review_outcomes(uuid,timestamptz,timestamptz,uuid,text,text,text)
  to authenticated;
notify pgrst, 'reload schema';
