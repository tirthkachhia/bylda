import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const org = id(1),
  otherOrg = id(2),
  owner = id(10),
  manager = id(11),
  agent = id(12),
  peer = id(13),
  outsider = id(14),
  rep = id(20),
  peerRep = id(21),
  event = id(30),
  call = id(40),
  report = id(50);
export {
  id,
  org,
  otherOrg,
  owner,
  manager,
  agent,
  peer,
  outsider,
  rep,
  peerRep,
  event,
  call,
  report,
};
export async function handoffDatabase() {
  const db = new PGlite();
  await db.exec(`
 create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',coalesce(nullif(current_setting('request.jwt.claim.aal',true),''),'aal1'))$$;
 create table auth.users(id uuid primary key);
 create table auth.mfa_factors(user_id uuid,status text);
 create table organizations(id uuid primary key);
 create type public.org_role as enum ('owner','admin','manager','member');
 create table organization_members(organization_id uuid,user_id uuid,role public.org_role,primary key(organization_id,user_id));
 create function is_org_member(o uuid,u uuid) returns boolean language sql stable security definer as $$select exists(select 1 from organization_members where organization_id=o and user_id=u)$$;
 create function is_org_admin(o uuid,u uuid) returns boolean language sql stable security definer as $$select exists(select 1 from organization_members where organization_id=o and user_id=u and role in ('owner','admin'))$$;
 create function coaching_is_manager(o uuid) returns boolean language sql stable security definer as $$select exists(select 1 from organization_members where organization_id=o and user_id=auth.uid() and role in ('owner','admin','manager'))$$;
 create table reps(id uuid primary key default gen_random_uuid(),organization_id uuid,user_id uuid,created_by uuid,name text);
 create table coaching_teams(id uuid primary key,organization_id uuid,manager_id uuid,rep_ids uuid[]);
 create table contacts(id uuid primary key,org_id uuid,first_name text,last_name text,company text);
 create table calls(id uuid primary key,organization_id uuid,rep_id uuid,user_id uuid,contact_id uuid,provider text,disposition text,metadata jsonb default '{}',created_at timestamptz default now(),started_at timestamptz);
 create table call_transcripts(id uuid primary key default gen_random_uuid(),organization_id uuid,call_id uuid,transcript_text text);
 create table call_insights(id uuid primary key default gen_random_uuid(),organization_id uuid,call_id uuid,summary text);
 create table coaching_analysis_runs(id uuid primary key,organization_id uuid,call_id uuid,rep_id uuid,started_at timestamptz default now(),call_occurred_at timestamptz default now(),analysis jsonb,prompt_version text,taxonomy_version text,models jsonb,playbook_version_id uuid);
 create table coaching_behavior_events(id uuid primary key,organization_id uuid,call_id uuid,rep_id uuid,run_id uuid,occurrence_key text,family text,opportunity text,result text,assessment jsonb,evidence jsonb);
 create table coaching_behavior_feedback(id uuid primary key,event_id uuid,reviewed_by uuid,accuracy text,created_at timestamptz default now());
 create table coaching_reports(id uuid primary key,organization_id uuid,rep_id uuid,status text default 'running',report jsonb,input jsonb,call_ids uuid[] default '{}',call_count integer default 0,period_start date,period_end date,created_at timestamptz default now(),completed_at timestamptz,delivered_at timestamptz);
 create table coaching_report_schedules(id uuid primary key default gen_random_uuid(),organization_id uuid,rep_id uuid,created_by uuid,days integer,cadence text,next_run_at timestamptz,enabled boolean default true,last_report_id uuid references coaching_reports(id),last_error text,lease_token uuid,lease_expires_at timestamptz,created_at timestamptz default now());
 create table notifications(id uuid primary key default gen_random_uuid(),user_id uuid,type text,message text,created_at timestamptz default now());
 create table coaching_audit_log(id uuid primary key default gen_random_uuid(),organization_id uuid,actor_id uuid,entity_type text,entity_id text,action text,created_at timestamptz default now());
 grant usage on schema public,auth to authenticated,service_role;
 insert into auth.users values('${owner}'),('${manager}'),('${agent}'),('${peer}'),('${outsider}');
 insert into organizations values('${org}'),('${otherOrg}');
 insert into organization_members values('${org}','${owner}','owner'),('${org}','${manager}','manager'),('${org}','${agent}','member'),('${org}','${peer}','member'),('${otherOrg}','${outsider}','owner');
 insert into reps values('${rep}','${org}','${agent}','${manager}','Ada'),('${peerRep}','${org}','${peer}','${owner}','Peer');
 insert into coaching_teams values('${id(60)}','${org}','${manager}',array['${rep}'::uuid]);
 insert into contacts values('${id(70)}','${org}','Buyer','One','Literal %_needle');
 insert into calls(id,organization_id,rep_id,user_id,contact_id) values('${call}','${org}','${rep}','${agent}','${id(70)}'),('${id(41)}','${org}','${peerRep}','${peer}',null),('${id(42)}','${otherOrg}',null,'${outsider}',null);
 insert into call_transcripts(organization_id,call_id,transcript_text) values('${org}','${call}','Authorized transcript needle'),('${org}','${id(41)}','Private transcript needle'),('${otherOrg}','${id(42)}','Foreign transcript needle');
 insert into coaching_behavior_events values('${event}','${org}','${call}','${rep}','${id(80)}','objection:1','objection_resolution','eligible','concern','{"interpretation":"Original reading"}','{}');
 insert into coaching_reports(id,organization_id,rep_id,period_start,period_end) values('${report}','${org}','${rep}','2026-11-01','2026-11-08');
 `);
  const managers = readFileSync("supabase/migrations/20261111000002_manager_access.sql", "utf8");
  await db.exec(
    managers.slice(
      managers.indexOf("create or replace function public.coaching_can_manage_rep"),
      managers.indexOf("-- Restrictive policies"),
    ),
  );
  const assurance = readFileSync(
    "supabase/migrations/20261114000003_session_assurance.sql",
    "utf8",
  );
  await db.exec(assurance.slice(0, assurance.indexOf("do $$")));
  const audit = readFileSync(
    "supabase/migrations/20261103000004_workspace_preferences_audit.sql",
    "utf8",
  );
  await db.exec(
    audit.slice(
      audit.indexOf("create function public.audit_coaching_change"),
      audit.indexOf("create trigger notes_audit"),
    ),
  );
  for (const table of [
    "calls",
    "call_transcripts",
    "call_insights",
    "coaching_behavior_events",
    "coaching_analysis_runs",
  ]) {
    const field = table === "calls" ? "id" : "call_id";
    await db.exec(
      `alter table ${table} enable row level security;create policy scope on ${table} for select to authenticated using(coaching_can_view_call(organization_id,${field}));grant select on ${table} to authenticated;`,
    );
  }
  await db.exec(
    `alter table contacts enable row level security;create policy scope on contacts for select to authenticated using(is_org_member(org_id,auth.uid()));grant select on contacts,reps to authenticated;alter table notifications enable row level security;create policy own on notifications for select to authenticated using(user_id=auth.uid());grant select on notifications to authenticated;`,
  );
  await db.exec(
    readFileSync("supabase/migrations/20261201000001_coaching_search_disputes.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/20261205000002_recording_name_search.sql", "utf8"),
  );
  await db.exec(
    `update calls set metadata=coalesce(metadata,'{}')||'{"recording_name":"Recording & literal"}'`,
  );
  await db.exec(
    readFileSync("supabase/migrations/20261201000002_coaching_publications.sql", "utf8"),
  );
  await db.exec(readFileSync("supabase/migrations/20261201000003_coaching_objectives.sql", "utf8"));
  await db.exec(
    readFileSync("supabase/migrations/20261201000004_coaching_landscape_monitors.sql", "utf8"),
  );
  await db.exec(readFileSync("supabase/migrations/20261201000005_coaching_knowledge.sql", "utf8"));
  await db.exec(
    `alter table auth.users add column email text,add column email_confirmed_at timestamptz;alter table reps add column email text,add column status text default 'active';update auth.users set email='account-'||id::text||'@example.com',email_confirmed_at=now();update reps r set email=u.email from auth.users u where u.id=r.user_id;create table coaching_ask_history(id uuid primary key default gen_random_uuid(),organization_id uuid,user_id uuid,scope_key text,question text,answer text,citations jsonb,call_ids uuid[],created_at timestamptz default now());`,
  );
  await db.exec(
    managers.slice(
      managers.indexOf("create or replace function public.attach_coaching_agent"),
      managers.indexOf("-- This SECURITY DEFINER importer"),
    ),
  );
  await db.exec(
    readFileSync("supabase/migrations/20261201000006_coaching_invitations.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/20261201000007_coaching_reviewed_actions.sql", "utf8"),
  );
  await db.exec("alter table coaching_teams add column name text default 'Fixture team'");
  await db.exec(
    readFileSync("supabase/migrations/20261201000008_coaching_team_publications.sql", "utf8"),
  );
  await db.exec(
    "create table coaching_notification_preferences(user_id uuid primary key,muted_types text[])",
  );
  await db.exec(
    audit.slice(
      audit.indexOf("create function public.filter_coaching_notification"),
      audit.indexOf("create table public.coaching_audit_log"),
    ),
  );
  await db.exec(
    `update coaching_reports set report='{"headline":"Stored publication"}',input='{"source":"original"}',status='completed',completed_at=now() where id='${report}'`,
  );
  return db;
}
