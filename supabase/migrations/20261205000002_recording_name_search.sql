-- Search runs under the caller's RLS, including every transcript/contact lookup.
create or replace function public.coaching_search_calls(p_org uuid,p_query text)
returns setof public.calls language plpgsql stable security invoker set search_path=public,pg_temp as $$
begin
 if not public.coaching_session_verified() or not public.is_org_member(p_org,auth.uid()) then
  raise exception 'Verified workspace access required' using errcode='42501';
 end if;
 if p_query is null or length(trim(p_query))=0 or length(p_query)>200 then
  raise exception 'Enter a search up to 200 characters' using errcode='22023';
 end if;
 return query select c.* from public.calls c where c.organization_id=p_org and (
  position(lower(trim(p_query)) in lower(concat_ws(' ',c.id::text,c.disposition,c.provider,c.metadata->>'original_filename',c.metadata->>'recording_name')))>0
  or exists(select 1 from public.contacts t where t.id=c.contact_id and t.org_id=p_org
   and position(lower(trim(p_query)) in lower(concat_ws(' ',t.first_name,t.last_name,t.company)))>0)
  or exists(select 1 from public.reps r where r.id=c.rep_id and r.organization_id=p_org
   and position(lower(trim(p_query)) in lower(r.name))>0)
  or exists(select 1 from public.call_transcripts t where t.call_id=c.id and t.organization_id=p_org
   and position(lower(trim(p_query)) in lower(t.transcript_text))>0)
  or exists(select 1 from public.call_insights i where i.call_id=c.id and i.organization_id=p_org
   and position(lower(trim(p_query)) in lower(i.summary))>0)
 );
end $$;
revoke all on function public.coaching_search_calls(uuid,text) from public,anon;
grant execute on function public.coaching_search_calls(uuid,text) to authenticated;
