-- Provider snapshots are separate from rep statements, mutable pipeline labels
-- and manager dispositions. Only an explicit link chooses the index call.
create table public.coaching_sales_facts(
  organization_id uuid not null references public.organizations on delete cascade,
  lead_id uuid not null references public.leads on delete cascade,
  provider text not null check(provider in ('salesforce','gohighlevel','close_io')),
  external_id text not null check(length(external_id) between 1 and 200),
  changed_at timestamptz not null check(isfinite(changed_at)),
  recorded_at timestamptz not null default now(),
  status text not null check(status in ('open','won','lost','abandoned','unknown')),
  close_day date,
  inventory_location text, inventory_present boolean, inventory_checked_at timestamptz,
  provider_buyer text, status_at timestamptz,
  primary key(organization_id,lead_id,provider,external_id,changed_at)
);
create table public.coaching_sales_links(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  call_id uuid not null references public.calls on delete cascade,
  buyer_at_link uuid,
  lead_id uuid not null references public.leads on delete cascade,
  provider text not null, external_id text not null,
  meeting_id uuid references public.calendar_events on delete set null, scheduled_for timestamptz,
  rep_id uuid not null references public.reps on delete cascade,
  linked_by uuid references auth.users on delete set null,
  linked_at timestamptz not null default now(),
  removed_at timestamptz, removed_by uuid references auth.users on delete set null
);
create unique index sales_index_call on public.coaching_sales_links(organization_id,call_id) where removed_at is null;
create unique index sales_index_deal on public.coaching_sales_links(organization_id,provider,external_id) where removed_at is null;
create unique index sales_index_meeting on public.coaching_sales_links(organization_id,meeting_id) where removed_at is null;
alter table public.coaching_sales_links enable row level security;
alter table public.coaching_sales_facts enable row level security;
revoke all on public.coaching_sales_links,public.coaching_sales_facts from public,anon,authenticated;

create function public.ingest_coaching_sales(p_org uuid,p_provider text,p_rows jsonb)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;
begin
 if p_provider not in ('salesforce','gohighlevel','close_io') or jsonb_typeof(p_rows) is distinct from 'array'
   or jsonb_array_length(p_rows) not between 1 and 2500 then raise exception 'Invalid sales import'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) x where
    not exists(select 1 from leads l where l.organization_id=p_org and l.external_source=p_provider and l.external_id=x->>'external')
    or (x->>'at')::timestamptz>now()+interval '5 minutes') then raise exception 'Unmatched or future sales snapshot'; end if;
 -- Contradictory versions at exactly the same provider time are quarantined.
 insert into coaching_sales_facts as f(organization_id,lead_id,provider,external_id,changed_at,status,close_day)
 select p_org,l.id,p_provider,l.external_id,(x->>'at')::timestamptz,
    case when count(distinct jsonb_build_array(x->>'status',x->>'closed'))>1 then 'unknown' else min(x->>'status') end,
    case when count(distinct jsonb_build_array(x->>'status',x->>'closed'))=1 then min((x->>'closed')::date) end
 from jsonb_array_elements(p_rows) x join leads l on l.organization_id=p_org and l.external_source=p_provider and l.external_id=x->>'external'
 group by l.id,l.external_id,(x->>'at')::timestamptz
 on conflict(organization_id,lead_id,provider,external_id,changed_at) do update set status='unknown',close_day=null,recorded_at=now()
 where (f.status,f.close_day) is distinct from (excluded.status,excluded.close_day) and f.status<>'unknown';
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.ingest_coaching_sales(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.ingest_coaching_sales(uuid,text,jsonb) to service_role;

-- Local contact UUIDs survive CRM corrections. For a native HighLevel call,
-- require both provider IDs from the call source as well as the current buyer.
-- An imported recording from another source still needs a mapped CRM contact.
create or replace function public.coaching_ghl_buyer_matches(
 p_org uuid,p_buyer uuid,p_source text,p_meta jsonb,p_location text,p_external text
) returns boolean language sql stable set search_path=public,pg_temp as $$
 select coalesce(nullif(trim(p_location),'') is not null and nullif(trim(p_external),'') is not null
   and exists(select from public.contacts t where t.org_id=p_org and t.id=p_buyer
      and t.external_source='gohighlevel' and t.external_id=p_external)
   and (p_source is distinct from 'gohighlevel' or
       (p_meta->>'location_id'=p_location and p_meta->>'ghl_contact_id'=p_external)),false)
$$;
revoke all on function public.coaching_ghl_buyer_matches(uuid,uuid,text,jsonb,text,text) from public,anon,authenticated;

-- The caller must already be an administrator of this organization. Passing
-- null provider removes the exact link version originally displayed.
create function public.link_coaching_sale(p_org uuid,p_call uuid,p_provider text,p_external text,p_meeting uuid,p_previous uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare c calls; l leads; prior coaching_sales_links; new_id uuid;
begin
 if coaching_session_verified() is not true or is_org_admin(p_org,auth.uid()) is not true
    or coaching_can_view_call(p_org,p_call) is not true then raise exception 'Verified workspace admin required' using errcode='42501'; end if;
 select * into strict c from calls where id=p_call and organization_id=p_org for update;
 select * into prior from coaching_sales_links where organization_id=p_org and call_id=p_call and removed_at is null for update;
 if prior.id is distinct from p_previous then raise exception 'Link changed. Refresh first.' using errcode='40001'; end if;
 if prior.id is not null then update coaching_sales_links set removed_at=now(),removed_by=auth.uid() where id=prior.id; end if;
 if p_provider is null and p_previous is not null then return null; end if;
 if c.excluded_from_metrics or c.rep_id is null or c.started_at is null or c.started_at>now() or
    not exists(select 1 from reps where organization_id=p_org and id=c.rep_id and not excluded_from_metrics)
 then raise exception 'Check the call time, exclusions and representative first.'; end if;
 select * into l from leads where organization_id=p_org and external_source=p_provider and external_id=trim(p_external);
 if l.id is null or (p_provider='gohighlevel' and l.contact_id is null) or (l.contact_id is not null and c.contact_id is distinct from l.contact_id)
   or not coalesce((select p_provider<>'gohighlevel' or (inventory_present and
      coaching_ghl_buyer_matches(p_org,c.contact_id,c.provider,c.metadata,inventory_location,provider_buyer))
      from coaching_sales_facts
      where organization_id=p_org and lead_id=l.id and external_id=l.external_id and provider=p_provider
      order by changed_at desc limit 1),false)
 then raise exception 'Check the synced opportunity ID and contact.'; end if;
 if p_meeting is not null and not exists(select 1 from calendar_events m where m.id=p_meeting and m.organization_id=p_org
   and m.contact_id=c.contact_id and m.start_time>c.started_at and m.event_type in ('demo','meeting','follow_up','appointment'))
 then raise exception 'Check the meeting contact, type and date.'; end if;
 insert into coaching_sales_links(organization_id,call_id,lead_id,rep_id,buyer_at_link,provider,external_id,meeting_id,linked_by,scheduled_for)
 values(p_org,p_call,l.id,c.rep_id,c.contact_id,p_provider,l.external_id,p_meeting,auth.uid(),(select start_time from calendar_events where organization_id=p_org and id=p_meeting)) returning id into new_id;
 return new_id;
exception when unique_violation then raise exception 'This deal or meeting already has an index call.';
end $$;
revoke all on function public.link_coaching_sale(uuid,uuid,text,text,uuid,uuid) from public,anon;
grant execute on function public.link_coaching_sale(uuid,uuid,text,text,uuid,uuid) to authenticated;

create table public.coaching_review_decisions(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references organizations on delete cascade,
 objective_id uuid not null references coaching_objectives on delete cascade,
 rep_id uuid not null references reps on delete cascade, call_id uuid not null references calls on delete cascade,
 event_id uuid not null references coaching_canonical_observations on delete cascade,
 manager_id uuid not null references auth.users on delete cascade, recorded_at timestamptz not null default now(),
 decision text not null check(decision in ('keep','adjust','stop')),
 reason text not null check(reason in ('repeat','new_context','buyer_choice','priority','insufficient')),
 prep_minutes integer not null check(prep_minutes between 0 and 480),
 unique(organization_id,objective_id,rep_id,call_id)
);
alter table public.coaching_review_decisions enable row level security;
revoke all on public.coaching_review_decisions from public,anon,authenticated;
create function public.record_coaching_decision(p_org uuid,p_focus uuid,p_version integer,p_event uuid,p_decision text,p_reason text,p_minutes integer)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare o coaching_objectives; e coaching_current_canonical_observations; focus jsonb; saved uuid;
begin
 select * into o from coaching_objectives where organization_id=p_org and id=p_focus for update;
 if o.id is null or can_manage_coaching_objective(p_org,o.participant_ids) is not true then raise exception 'Manager scope required' using errcode='42501'; end if;
 if o.version is distinct from p_version or o.status not in ('monitoring','observing','review','completed') then raise exception 'Refresh the active focus'; end if;
 focus:=coaching_focus_evidence(p_org,p_focus);
 if focus#>>'{windows,followUp,state}' is distinct from 'current' or
    not coalesce((focus#>'{followUp,eventIds}') ? p_event::text,false) then raise exception 'Choose a current later finding'; end if;
 select * into e from coaching_current_canonical_observations where organization_id=p_org and id=p_event;
 if e.id is null or not exists(select 1 from coaching_objective_participants p where p.objective_id=p_focus and p.rep_id=e.rep_id and p.acknowledged_at<=e.call_occurred_at)
   or exists(select 1 from coaching_canonical_disputes d where d.event_id=e.id and d.status='open')
 then raise exception 'Use an undisputed call after acknowledgment'; end if;
 insert into coaching_review_decisions(organization_id,objective_id,rep_id,call_id,event_id,manager_id,decision,reason,prep_minutes)
 values(p_org,p_focus,e.rep_id,e.call_id,e.id,auth.uid(),p_decision,p_reason,p_minutes)
 on conflict(organization_id,objective_id,rep_id,call_id) do nothing returning id into saved;
 if saved is null then
  select id into saved from coaching_review_decisions where organization_id=p_org and objective_id=p_focus and call_id=e.call_id
    and manager_id=auth.uid() and event_id=p_event and decision=p_decision and reason=p_reason and prep_minutes=p_minutes;
  if saved is null then raise exception 'A decision already exists for this call. Refresh the plan.'; end if;
 end if;
 return saved;
end $$;
revoke all on function public.record_coaching_decision(uuid,uuid,integer,uuid,text,text,integer) from public,anon;
grant execute on function public.record_coaching_decision(uuid,uuid,integer,uuid,text,text,integer) to authenticated;

-- A saved report must not outlive access to a cited call.
create function public.coaching_sources_visible(p_org uuid,p_rep uuid,p_ids uuid[])
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select coaching_session_verified() and coaching_can_view_rep(p_org,p_rep) and p_ids is not null
 and exists(select 1 from reps r where r.organization_id=p_org and r.id=p_rep and not r.excluded_from_metrics)
 and not exists(select 1 from unnest(p_ids) src(id) where not exists(
    select 1 from calls c where c.organization_id=p_org and c.id=src.id and c.rep_id=p_rep
     and not c.excluded_from_metrics and coaching_can_view_call(p_org,c.id)))
$$;
revoke all on function public.coaching_sources_visible(uuid,uuid,uuid[]) from public,anon;
grant execute on function public.coaching_sources_visible(uuid,uuid,uuid[]) to authenticated;
create policy current_report_sources on public.coaching_reports as restrictive for select to authenticated
 using(status<>'completed' or public.coaching_sources_visible(organization_id,rep_id,call_ids));

create or replace function public.can_read_coaching_team_publication(p_id uuid) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from coaching_team_publications t where t.id=p_id and can_manage_coaching_objective(t.organization_id,t.participant_ids)
   and not exists(select 1 from unnest(t.call_ids) c where coaching_can_view_call(t.organization_id,c) is not true)
   and not exists(select 1 from unnest(t.source_report_ids) src(id) where not exists(
     select 1 from coaching_reports r where r.id=src.id and r.organization_id=t.organization_id
      and r.rep_id=any(t.participant_ids) and coaching_sources_visible(t.organization_id,r.rep_id,r.call_ids))))
$$;

create function public.coaching_reports_to_review(p_org uuid,p_rep uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'date',period_end,'issue',issue) order by period_end desc),'[]'::jsonb) from (
   select r.id,r.period_end,case when exists(
      select 1 from unnest(r.call_ids) c where coaching_can_view_call(p_org,c) is not true
       or not exists(select 1 from calls where id=c and organization_id=p_org and rep_id=r.rep_id and not excluded_from_metrics)
     ) then 'Source unavailable'
     when exists(select 1 from coaching_canonical_disputes d join coaching_canonical_observations e on d.event_id=e.id
       where d.organization_id=p_org and e.organization_id=p_org and e.call_id=any(r.call_ids)
        and (d.status='open' or (d.status='rejected' and coalesce(d.resolved_at,d.created_at)>r.completed_at))) then 'Finding challenged'
     when exists(select 1 from coaching_canonical_runs cr where cr.organization_id=p_org and cr.call_id=any(r.call_ids) and cr.completed_at>r.completed_at) then 'Newer review' end issue
   from coaching_reports r where r.organization_id=p_org and r.status='completed'
    and coaching_session_verified() and is_org_member(p_org,auth.uid()) and coaching_can_manage_rep(p_org,r.rep_id)
    and (p_rep is null or p_rep=r.rep_id)
 ) archive where issue is not null
$$;
revoke all on function public.coaching_reports_to_review(uuid,uuid) from public,anon;
grant execute on function public.coaching_reports_to_review(uuid,uuid) to authenticated;

create function public.coaching_sales_evidence(p_org uuid,p_days integer,p_rep uuid,p_call uuid,p_focus uuid,p_report uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  objective jsonb; sample jsonb; period_name text; ref_ids uuid[]; ids uuid[]; old_ids uuid[]; later_ids uuid[];
  result jsonb; admin boolean; permitted uuid[]; managers uuid[]; published timestamptz; selection uuid[];
begin
 if coaching_session_verified() is not true or is_org_member(p_org,auth.uid()) is not true
   or (p_rep is not null and coaching_can_view_rep(p_org,p_rep) is not true)
   or (p_call is not null and coaching_can_view_call(p_org,p_call) is not true)
 then raise exception 'Workspace access required' using errcode='42501'; end if;
 if p_days is null or p_days not between 1 and 180 or num_nonnulls(p_call,p_focus,p_report)>1 then raise exception 'Invalid sales scope'; end if;
 admin:=is_org_admin(p_org,auth.uid());
 if p_focus is not null then
   objective:=coaching_focus_evidence(p_org,p_focus);
   if objective is null then raise exception 'Focus unavailable'; end if;
   foreach period_name in array array['baseline','followUp'] loop
     sample:=objective->period_name;
     if sample is null or sample='null'::jsonb then continue; end if;
     if objective#>>array['windows',period_name,'state'] is distinct from 'current' then raise exception 'Refresh the changed focus'; end if;
     select array_agg(distinct e.call_id) into ref_ids
       from jsonb_array_elements_text(sample->'eventIds') t(id)
       join coaching_current_canonical_observations e on e.id=t.id::uuid and e.organization_id=p_org;
     if period_name='baseline' then old_ids:=ref_ids; else later_ids:=ref_ids; end if;
   end loop;
   selection:=coalesce(old_ids,'{}')||coalesce(later_ids,'{}');
 elsif p_report is not null then
   select call_ids,completed_at into selection,published from coaching_reports
    where organization_id=p_org and id=p_report and status='completed' and coaching_sources_visible(p_org,rep_id,call_ids);
   if not found then
     select call_ids,created_at into selection,published from coaching_team_publications
      where organization_id=p_org and id=p_report and can_read_coaching_team_publication(p_report);
   end if;
   if selection is null or exists(select from unnest(selection) x where coaching_can_view_call(p_org,x) is not true)
     then raise exception 'Report sources unavailable' using errcode='42501'; end if;
 elsif p_call is not null then selection:=array[p_call]; end if;
 -- Resolve the same membership and rep permissions once per roster member.
 -- The verified session and tenant are checked above. Assigned calls still
 -- require rep visibility, and unassigned calls use the exact call ACL.
 select array_agg(r.id),array_agg(r.id) filter(where coaching_can_manage_rep(p_org,r.id))
 into permitted,managers from reps r where r.organization_id=p_org and not r.excluded_from_metrics
   and (p_rep is null or r.id=p_rep) and coaching_can_view_rep(p_org,r.id);
 select array_agg(id) into ids from (
   select c.id from calls c where c.organization_id=p_org and not c.excluded_from_metrics
   and case when c.rep_id is null then coaching_can_view_call(p_org,c.id) else c.rep_id=any(permitted) end
   and (p_rep is null or c.rep_id=p_rep)
   and ((selection is not null and c.id=any(selection)) or (selection is null
      and coalesce(c.started_at,c.created_at)>=now()-make_interval(days=>p_days) and coalesce(c.started_at,c.created_at)<=now()))
   limit 5001
 ) chosen;
 if cardinality(ids)>5000 then raise exception 'Narrow the sales period or choose a representative'; end if;
 with scoped as materialized (
  select c.id,c.rep_id,c.contact_id,c.provider call_source,c.metadata call_metadata,c.started_at,c.duration,coalesce(c.started_at,c.created_at) at_time,
   (c.excluded_from_metrics or coalesce(r.excluded_from_metrics,false)) excluded,
   exists(select 1 from call_transcripts t where t.organization_id=p_org and t.call_id=c.id
      and (nullif(trim(t.transcript_text),'') is not null or (jsonb_typeof(t.structured_turns)='array' and t.structured_turns<>'[]'::jsonb))) transcribed,
   coaching_review_state(c) review_state
  from calls c left join reps r on r.id=c.rep_id and r.organization_id=p_org where c.organization_id=p_org and c.id=any(ids)
 ), current_events as materialized (
  select * from coaching_current_canonical_observations where organization_id=p_org and call_id=any(ids)
 ), findings as (
  select e.call_id,e.behavior_key,
   bool_or(d.id is not null) pending,
   case when count(distinct e.stage)=1 then min(e.stage) end stage,
   count(*) filter(where observed) successes,count(*) opportunities,
   bool_and(cr.source_snapshot->>'review_protocol' is not distinct from 'paired-turns-v2') paired
  from current_events e
  join coaching_canonical_runs cr on cr.id=e.run_id and cr.organization_id=p_org
  left join coaching_canonical_disputes d on d.event_id=e.id and d.organization_id=p_org and d.status='open'
  where e.organization_id=p_org and e.call_id=any(ids) group by e.call_id,e.behavior_key
 ), evidence as (
  select call_id,jsonb_object_agg(behavior_key,jsonb_build_object('yes',successes,'n',opportunities,'pending',pending,'paired',paired,'stage',stage)) signals
  from findings group by call_id
 ), joined as (
  select c.*,e.signals,k.id link_id,k.provider,k.external_id,k.meeting_id,k.linked_at,k.scheduled_for,
    f.status,f.changed_at,f.close_day,coalesce(f.inventory_checked_at,f.recorded_at) recorded_at,f.status_at,
    m.status appointment,m.start_time meeting_time,m.end_time meeting_end,
    (l.id is not null and c.started_at is not null and k.rep_id=c.rep_id and
     (k.provider<>'gohighlevel' or (f.inventory_present is true and k.buyer_at_link=c.contact_id and
      coaching_ghl_buyer_matches(p_org,c.contact_id,c.call_source,c.call_metadata,f.inventory_location,f.provider_buyer))) and
     ((l.contact_id is null and k.provider<>'gohighlevel') or l.contact_id=c.contact_id) and not c.excluded) valid,
    exists(select 1 from coaching_canonical_observations ev join coaching_canonical_disputes d on d.event_id=ev.id
      where ev.call_id=c.id and ev.organization_id=p_org and d.organization_id=p_org
      and (d.status='open' or (d.status='rejected' and coalesce(d.resolved_at,d.created_at)>published))) flagged
  from scoped c left join evidence e on e.call_id=c.id
  left join coaching_sales_links k on k.call_id=c.id and k.organization_id=p_org and k.removed_at is null
  left join leads l on l.id=k.lead_id and l.organization_id=p_org and l.external_id=k.external_id and l.external_source=k.provider
  left join lateral (select * from coaching_sales_facts s where s.organization_id=p_org and s.lead_id=l.id
    and s.provider=k.provider and s.external_id=k.external_id and s.changed_at<=now() order by s.changed_at desc limit 1) f on true
  left join calendar_events m on m.organization_id=p_org and m.id=k.meeting_id and m.contact_id=c.contact_id
    and m.event_type in ('demo','meeting','follow_up','appointment') and m.start_time>c.started_at
 )
 select jsonb_build_object('asOf',now(),'admin',admin,'rows',coalesce(jsonb_agg(jsonb_build_object(
  'id',id,'rep',rep_id,'at',at_time,'minutes',ceil(greatest(0,duration)/60.0),'assigned',rep_id is not null,'timed',started_at is not null,
  'transcribed',transcribed,'review',review_state,'excluded',excluded,'flagged',flagged,
  'decisions',case when rep_id=any(managers) and not excluded then
   (select coalesce(jsonb_agg(jsonb_build_object('decision',x.decision,'reason',x.reason,'minutes',x.prep_minutes,'at',x.recorded_at,'event',x.event_id)),'[]')
    from coaching_review_decisions x where x.organization_id=p_org and x.call_id=joined.id and x.rep_id=joined.rep_id and (p_focus is null or x.objective_id=p_focus)
    and exists(select 1 from current_events ev where ev.id=x.event_id and ev.call_id=x.call_id)
    and not exists(select 1 from coaching_canonical_disputes d where d.event_id=x.event_id and d.status='open')) else '[]'::jsonb end,
  'signals',coalesce(signals,'{}'),'period',case when id=any(old_ids) then 'baseline' when id=any(later_ids) then 'followUp' end,
  'rescheduled',coalesce(valid and meeting_time<>scheduled_for,false),
  'choices',case when admin and p_call is not null and not excluded and contact_id is not null and started_at is not null then
    jsonb_build_object('opportunities',coalesce((select jsonb_agg(jsonb_build_object('provider',item.external_source,'external',item.external_id) order by item.external_source,item.external_id)
      from (select l.external_source,l.external_id from leads l where l.organization_id=p_org and l.contact_id=joined.contact_id
        and (select l.external_source<>'gohighlevel' or (f.inventory_present and
          coaching_ghl_buyer_matches(p_org,joined.contact_id,joined.call_source,joined.call_metadata,f.inventory_location,f.provider_buyer))
          from coaching_sales_facts f
          where f.organization_id=p_org and f.lead_id=l.id and f.external_id=l.external_id and f.provider=l.external_source
          order by f.changed_at desc limit 1)
        and not exists(select 1 from coaching_sales_links k where k.organization_id=p_org and k.provider=l.external_source and k.external_id=l.external_id and k.removed_at is null and k.call_id<>joined.id)
        order by l.external_source,l.external_id limit 20) item),'[]'::jsonb),
      'meetings',coalesce((select jsonb_agg(jsonb_build_object('id',item.id,'start',item.start_time,'type',item.event_type) order by item.start_time,item.id)
       from (select m.id,m.start_time,m.event_type from calendar_events m where m.organization_id=p_org and m.contact_id=joined.contact_id
        and m.event_type in ('demo','meeting','follow_up','appointment') and m.start_time>joined.started_at
        and not exists(select 1 from coaching_sales_links k where k.organization_id=p_org and k.meeting_id=m.id and k.removed_at is null and k.call_id<>joined.id)
        order by m.start_time,m.id limit 20) item),'[]'::jsonb)) end,
  'link',case when admin and p_call is not null then link_id end,
  'external',case when admin and p_call is not null then external_id end,
  'meetingId',case when admin and p_call is not null then meeting_id end,
  'provider',case when valid then provider end,'updated',case when valid then changed_at end,
  'synced',case when valid then recorded_at end,'closeDay',case when valid then close_day end,
  'sale',case when not valid or valid is null then case when link_id is null then 'unlinked' else 'check' end
     when changed_at is null or status='unknown' then 'unknown'
     when close_day is not null and (close_day<(started_at at time zone 'UTC')::date or close_day>(now() at time zone 'UTC')::date) then 'check'
     when status in ('won','lost','abandoned') and (changed_at<started_at or status_at<started_at) then 'check'
     else status end,
  'meeting',case when valid is not true then 'unlinked'
    when meeting_time<=started_at+interval '14 days' and appointment='completed' and meeting_end<=now() then 'held'
    when meeting_time<=started_at+interval '14 days' and appointment='no_show' and meeting_time<=now() then 'no_show'
    when meeting_time<=started_at+interval '14 days' and appointment='cancelled' then 'cancelled'
    when meeting_time>started_at+interval '14 days' then 'outside'
    when started_at+interval '14 days'>now() then 'pending' else 'unknown' end
 ) order by at_time desc,id),'[]'::jsonb)) into result from joined;
 return result;
end $$;
revoke all on function public.coaching_sales_evidence(uuid,integer,uuid,uuid,uuid,uuid) from public,anon;
grant execute on function public.coaching_sales_evidence(uuid,integer,uuid,uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
