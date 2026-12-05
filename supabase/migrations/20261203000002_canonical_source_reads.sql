create function public.read_coaching_canonical_observations(p_org uuid,p_calls uuid[] default null,p_since timestamptz default null,p_until timestamptz default null,p_rep uuid default null,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then raise exception 'Verified workspace access required' using errcode='42501'; end if;
 if p_offset is null or p_offset<0 or p_offset>100000 or cardinality(p_calls)>100 then raise exception 'Invalid source page'; end if;
 if (p_since is null)<>(p_until is null) or (p_since is not null and (not isfinite(p_since) or not isfinite(p_until) or p_until<=p_since or p_until-p_since>interval '180 days')) then raise exception 'Choose a source window of up to 180 days'; end if;
 if p_rep is not null and not public.coaching_can_view_rep(p_org,p_rep) then raise exception 'Representative scope is not authorized' using errcode='42501'; end if;
 if p_calls is not null and exists(select 1 from unnest(p_calls) id where not public.coaching_can_view_call(p_org,id)) then raise exception 'Conversation scope is not authorized' using errcode='42501'; end if;
 with authorized as(select * from coaching_current_canonical_observations e where organization_id=p_org
  and (p_calls is null or call_id=any(p_calls)) and (p_rep is null or rep_id=p_rep)
  and (p_since is null or (call_occurred_at>=p_since and call_occurred_at<p_until))
  and public.coaching_can_view_call(p_org,call_id) and (rep_id is null or public.coaching_can_view_rep(p_org,rep_id))),
 page as(select * from authorized order by call_occurred_at desc,id offset p_offset limit 100)
 select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(page) order by call_occurred_at desc,id) from page),'[]'),
  'total',(select count(*) from authorized),'nextOffset',case when (select count(*) from authorized)>p_offset+100 then p_offset+100 else null end) into result;
 return result;
end $$;
revoke all on function public.read_coaching_canonical_observations(uuid,uuid[],timestamptz,timestamptz,uuid,integer) from public,anon;
grant execute on function public.read_coaching_canonical_observations(uuid,uuid[],timestamptz,timestamptz,uuid,integer) to authenticated;
