-- Only administrators operating on verified identical files register duplicates.
-- The existing exclusion flag keeps copies out of every aggregate and report.
create table public.coaching_recording_duplicates (
  call_id uuid primary key references public.calls(id) on delete cascade,
  counted_call_id uuid not null references public.calls(id) on delete restrict,
  marked_at timestamptz not null default now(),
  check (call_id <> counted_call_id)
);
alter table public.coaching_recording_duplicates enable row level security;
revoke all on public.coaching_recording_duplicates from public,anon,authenticated;
grant all on public.coaching_recording_duplicates to service_role;

-- Exclusions normally hide records completely. Only expose a review of explicitly
-- mapped copies to verified managers with access to BOTH sides, never test data.
create function public.coaching_duplicate_reviews(p_org uuid)
returns table(id uuid, counted_id uuid, uploaded_at timestamptz, rep_name text, counted_rep text, summary text)
language sql stable security definer set search_path=public,pg_temp as $$
 select c.id, original.id, c.created_at, r.name::text, owner_rep.name::text,
        (select i.summary::text from public.call_insights i
         where i.organization_id=p_org and i.call_id=c.id order by i.created_at desc limit 1)
 from public.coaching_recording_duplicates d
 join public.calls c on c.id=d.call_id and c.organization_id=p_org and c.excluded_from_metrics
 join public.calls original on original.id=d.counted_call_id and original.organization_id=p_org
   and original.user_id=c.user_id and not original.excluded_from_metrics
 left join public.reps r on r.id=c.rep_id and r.organization_id=p_org
 left join public.reps owner_rep on owner_rep.id=original.rep_id and owner_rep.organization_id=p_org
 where public.coaching_session_verified() and public.is_org_member(p_org,auth.uid())
   and public.coaching_is_manager(p_org)
   and public.coaching_can_view_call(p_org,original.id)
   and (c.rep_id is null or (r.id is not null and not r.excluded_from_metrics))
   and (public.is_org_admin(p_org,auth.uid()) or public.coaching_can_manage_rep(p_org,c.rep_id)
       or (c.rep_id is null and c.user_id=auth.uid()))
 order by c.created_at desc,c.id
$$;
revoke all on function public.coaching_duplicate_reviews(uuid) from public,anon;
grant execute on function public.coaching_duplicate_reviews(uuid) to authenticated;
