// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
let db: PGlite;
async function asUser(user: string, aal = "aal1") {
  await db.exec("reset role");
  await db.query(
    "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.aal',$2,false)",
    [user, aal],
  );
  await db.exec("set role authenticated");
}
beforeAll(async () => {
  db = new PGlite();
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
  await db.exec("alter table organizations add column name text default 'Inviting workspace'");
  await db.exec(
    readFileSync("supabase/migrations/20261223000003_pending_invitation_names.sql", "utf8"),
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
}, 20000);
afterAll(() => db?.close());

async function sampleEvents(
  seed: number,
  count: number,
  strengths: number,
  at: string,
  complete = true,
) {
  await db.exec("reset role");
  for (let i = 0; i < count; i++) {
    const callId = id(seed + Math.floor(i / 2)),
      runId = id(seed + 100 + Math.floor(i / 2)),
      eventId = id(seed + 200 + i);
    await db.query(
      "insert into calls(id,organization_id,rep_id,user_id) values($1,$2,$3,$4) on conflict do nothing",
      [callId, org, rep, agent],
    );
    await db.query(
      "insert into coaching_analysis_runs(id,organization_id,call_id,rep_id,call_occurred_at,analysis,prompt_version,taxonomy_version,models) values($1,$2,$3,$4,$5,$6,'fixture-prompt','fixture-taxonomy','[\"fixture-model\"]') on conflict do nothing",
      [
        runId,
        org,
        callId,
        rep,
        at,
        JSON.stringify({
          coverage: { complete },
          context: { objective: "clarify the concern", constraints: "standard call" },
        }),
      ],
    );
    await db.query(
      "insert into coaching_behavior_events values($1,$2,$3,$4,$5,$6,'objection_resolution','eligible',$7,$8,'{}')",
      [
        eventId,
        org,
        callId,
        rep,
        runId,
        `fixture:${i}`,
        i < strengths ? "strength" : "concern",
        JSON.stringify({ stage: "discovery", confidence: "high" }),
      ],
    );
  }
}

describe("measured objectives and action reconciliation", () => {
  let definition: string, initialInput: Record<string, unknown>;
  const objectiveId = id(500),
    groupId = id(501),
    initialKey = id(510);
  async function save(
    idValue: string,
    version: number,
    input: Record<string, unknown>,
    key: string,
  ) {
    return (
      await db.query<{ value: Record<string, unknown> }>(
        "select save_coaching_objective($1,$2,$3,$4,$5) value",
        [org, idValue, version, JSON.stringify(input), key],
      )
    ).rows[0].value;
  }
  it("requires explicit methodology approval and measures authorized source rows", async () => {
    await asUser(agent, "aal2");
    await expect(
      db.query(
        "select publish_coaching_behavior_definition($1,'clarification','Clarification','Fixture eligibility rule','objection_resolution',array['discovery'],5,3)",
        [org],
      ),
    ).rejects.toThrow("methodology approval");
    await asUser(owner);
    const d = await db.query<{ id: string }>(
      "select id from publish_coaching_behavior_definition($1,'clarification','Clarification','Fixture eligibility rule','objection_resolution',array['discovery'],5,3)",
      [org],
    );
    definition = d.rows[0].id;
    await sampleEvents(1000, 6, 3, new Date(Date.now() - 10 * 86400000).toISOString());
    await sampleEvents(2000, 6, 6, new Date(Date.now() - 9 * 86400000).toISOString(), false);
    await asUser(agent, "aal2");
    const preview = (
      await db.query<{
        value: { eligible: number; observed: number; calls: number; rateAvailable: boolean };
      }>("select preview_coaching_objective($1,$2,array[$3::uuid]) value", [org, definition, rep])
    ).rows[0].value;
    expect(preview).toMatchObject({ eligible: 6, observed: 3, calls: 3, rateAvailable: true });
    await expect(
      db.query("select preview_coaching_objective($1,$2,array[$3::uuid])", [
        org,
        definition,
        peerRep,
      ]),
    ).rejects.toThrow("scope is not authorized");
  });
  it("freezes baseline and participants, and replays a committed request by the same key", async () => {
    await asUser(manager);
    const preview = (
      await db.query<{ value: { eventIds: string[] } }>(
        "select preview_coaching_objective($1,$2,array[$3::uuid]) value",
        [org, definition, rep],
      )
    ).rows[0].value;
    initialInput = {
      title: "Clarify before answering",
      definitionId: definition,
      participantIds: [rep],
      targetEligible: 5,
      observationEnd: new Date(Date.now() + 42 * 86400000).toISOString(),
      status: "assigned",
      reviewed: true,
      baselineEventIds: preview.eventIds,
    };
    const first = await save(objectiveId, 0, initialInput, initialKey);
    expect(first).toMatchObject({
      id: objectiveId,
      version: 1,
      status: "assigned",
      baseline: { eligible: 6, observed: 3 },
      participantIds: [rep],
    });
    expect(await save(objectiveId, 0, initialInput, initialKey)).toEqual(first);
    await expect(
      save(objectiveId, 0, { ...initialInput, title: "Changed payload" }, initialKey),
    ).rejects.toThrow("different action");
    await expect(save(objectiveId, 1, { status: "observing" }, id(511))).rejects.toThrow(
      "not ready",
    );
  });
  it("requires the participant's acknowledgement and rejects stale transitions", async () => {
    await asUser(agent, "aal2");
    const acknowledged = await db.query<{ value: { version: number; status: string } }>(
      "select acknowledge_coaching_objective($1,$2,1,$3) value",
      [org, objectiveId, id(512)],
    );
    expect(acknowledged.rows[0].value).toMatchObject({ version: 2, status: "accepted" });
    await asUser(manager);
    await expect(save(objectiveId, 1, { status: "observing" }, id(513))).rejects.toThrow(
      "Objective changed",
    );
    const started = await save(
      objectiveId,
      2,
      { status: "observing", baseline: { eligible: 999 }, participantIds: [peerRep] },
      id(514),
    );
    expect(started).toMatchObject({
      version: 3,
      status: "observing",
      baseline: { eligible: 6 },
      participantIds: [rep],
    });
    await expect(save(objectiveId, 3, { status: "review" }, id(515))).rejects.toThrow(
      "sample is incomplete",
    );
  });
  it("uses observed follow-up events instead of submitted measurements, preserving identity", async () => {
    await db.exec("reset role");
    await db.query(
      "update coaching_objectives set observation_start=now()-interval '1 hour',baseline=jsonb_set(baseline,'{period,end}',to_jsonb(now()-interval '2 hours')) where id=$1",
      [objectiveId],
    );
    await sampleEvents(3000, 6, 4, new Date(Date.now() - 30 * 60000).toISOString());
    await asUser(manager);
    const review = await save(
      objectiveId,
      3,
      { status: "review", followUp: { eligible: 999 } },
      id(516),
    );
    expect(review).toMatchObject({
      id: objectiveId,
      version: 4,
      followUp: { eligible: 6, observed: 4 },
    });
    const complete = await save(objectiveId, 4, { status: "completed" }, id(517));
    expect(complete).toMatchObject({
      id: objectiveId,
      version: 5,
      status: "completed",
      result: { conclusion: "descriptive_comparison" },
    });
    const reopened = await save(objectiveId, 5, { status: "follow-up" }, id(518));
    expect(reopened).toMatchObject({
      id: objectiveId,
      version: 6,
      status: "follow-up",
      followUp: { eligible: 0 },
    });
  });
  it("rejects a null expected version instead of bypassing concurrency protection", async () => {
    await asUser(manager);
    await expect(
      db.query("select save_coaching_objective($1,$2,null,$3,$4)", [
        org,
        objectiveId,
        JSON.stringify({ status: "monitoring" }),
        id(524),
      ]),
    ).rejects.toThrow("Objective changed");
    await expect(
      db.query("select save_coaching_objective($1,$2,null,$3,$4)", [
        org,
        id(503),
        JSON.stringify(initialInput),
        id(525),
      ]),
    ).rejects.toThrow("require version zero");
  });
  it("keeps a frozen baseline but withholds comparisons after its source is corrected", async () => {
    await db.exec("reset role");
    await db.query(
      `insert into coaching_objectives(id,organization_id,definition_id,title,participant_ids,created_by,status,baseline,observation_start,observation_end,target_eligible)
      select $1,organization_id,definition_id,title,participant_ids,created_by,'review',baseline,now()-interval '1 hour',observation_end,target_eligible from coaching_objectives where id=$2`,
      [id(502), objectiveId],
    );
    await db.query(
      `insert into coaching_behavior_feedback(id,event_id,reviewed_by,accuracy) select $1,(baseline->'eventIds'->>0)::uuid,$2,'incorrect' from coaching_objectives where id=$3`,
      [id(522), manager, objectiveId],
    );
    await asUser(manager);
    const result = await save(id(502), 1, { status: "completed" }, id(523));
    expect(result).toMatchObject({
      baseline: { eligible: 6 },
      result: { conclusion: "no_conclusion" },
    });
    await db.exec("reset role");
    await db.query("delete from coaching_behavior_feedback where id=$1", [id(522)]);
  });
  it("projects group objectives to each rep without returning peer baselines", async () => {
    await asUser(owner);
    await save(
      groupId,
      0,
      {
        title: "Group practice",
        definitionId: definition,
        participantIds: [rep, peerRep],
        targetEligible: 5,
        observationEnd: new Date(Date.now() + 42 * 86400000).toISOString(),
        status: "assigned",
        reviewed: true,
      },
      id(519),
    );
    await asUser(agent, "aal2");
    const own = (
      await db.query<{ value: Array<{ id: string; participantIds: string[]; scope: string }> }>(
        "select list_coaching_objectives($1) value",
        [org],
      )
    ).rows[0].value.find((o) => o.id === groupId);
    expect(own).toMatchObject({ participantIds: [rep], scope: "personal_projection" });
    expect(JSON.stringify(own)).not.toContain(peerRep);
    await db.query("select acknowledge_coaching_objective($1,$2,1,$3)", [org, groupId, id(520)]);
    await asUser(peer);
    const ack = (
      await db.query<{ value: { status: string; participantIds: string[] } }>(
        "select acknowledge_coaching_objective($1,$2,2,$3) value",
        [org, groupId, id(521)],
      )
    ).rows[0].value;
    expect(ack).toMatchObject({ status: "accepted", participantIds: [peerRep] });
    await expect(db.query("select * from coaching_action_receipts")).rejects.toThrow(
      "permission denied",
    );
  });
  it("rechecks permissions when an action receipt is read after a role change", async () => {
    await db.exec("reset role");
    await db.query("update organization_members set role='member' where user_id=$1", [owner]);
    await asUser(owner);
    await expect(db.query("select coaching_action_status($1,$2)", [org, id(519)])).rejects.toThrow(
      "no longer authorized",
    );
    await db.exec("reset role");
    await db.query("update organization_members set role='owner' where user_id=$1", [owner]);
  });
  it("derives canonical landscape figures from the same source rule and keeps empty comparisons unavailable", async () => {
    await asUser(agent, "aal2");
    const rows = (
      await db.query<{ value: Array<{ current: { eligible: number }; comparable: boolean }> }>(
        "select coaching_behavior_landscape($1,now()-interval '30 days',now(),$2) value",
        [org, rep],
      )
    ).rows[0].value;
    expect(rows[0]).toMatchObject({ current: { eligible: 12 }, comparable: false });
    await expect(
      db.query("select coaching_behavior_landscape($1,now()-interval '30 days',now(),$2)", [
        org,
        peerRep,
      ]),
    ).rejects.toThrow("scope is not authorized");
  });
});

describe("reviewed knowledge publication", () => {
  const knowledge = id(600),
    general = id(601);
  async function change(
    idValue: string,
    version: number,
    intent: string,
    input: Record<string, unknown>,
    key: string,
  ) {
    return (
      await db.query<{ value: Record<string, unknown> }>(
        "select save_coaching_knowledge($1,$2,$3,$4,$5,$6) value",
        [org, idValue, version, intent, JSON.stringify(input), key],
      )
    ).rows[0].value;
  }
  it("keeps a personal source-backed draft private and preserves its immutable revisions", async () => {
    await asUser(agent, "aal2");
    await change(
      knowledge,
      0,
      "save",
      {
        title: "Clarifying a concern",
        guidance: "Ask what the buyer means before answering.",
        visibility: "personal",
        evidenceIds: [event],
      },
      id(610),
    );
    await asUser(peer);
    expect(
      (await db.query<{ value: unknown[] }>("select list_coaching_knowledge($1) value", [org]))
        .rows[0].value,
    ).toEqual([]);
    await asUser(agent, "aal2");
    const submitted = await change(knowledge, 1, "submit", {}, id(611));
    expect(submitted).toMatchObject({ version: 2, status: "submitted" });
    await expect(
      change(knowledge, 2, "approve", { changeNote: "Self approval" }, id(612)),
    ).rejects.toThrow("authorized reviewer");
    await asUser(manager);
    const approved = await change(
      knowledge,
      2,
      "approve",
      { changeNote: "Reviewed the actual source" },
      id(613),
    );
    expect(approved).toMatchObject({ version: 3, status: "reviewed", maturity: "reviewed" });
    await asUser(peer);
    expect(
      (await db.query<{ value: unknown[] }>("select list_coaching_knowledge($1) value", [org]))
        .rows[0].value,
    ).toEqual([]);
  });
  it("publishes general guidance only after authorized review, retaining the prior published version during edits", async () => {
    await asUser(agent, "aal2");
    await change(
      general,
      0,
      "save",
      {
        title: "General guidance",
        guidance: "A candidate practice, not proven efficacy.",
        visibility: "personal",
        evidenceIds: [],
      },
      id(614),
    );
    await change(general, 1, "submit", {}, id(615));
    await asUser(manager);
    await change(general, 2, "approve", { changeNote: "Approved as guidance" }, id(616));
    await asUser(agent, "aal2");
    await change(
      general,
      3,
      "save",
      {
        title: "Unreviewed replacement",
        guidance: "This is a new private candidate.",
        visibility: "organization",
        evidenceIds: [],
      },
      id(617),
    );
    await asUser(peer);
    const published = (
      await db.query<{
        value: Array<{ id: string; title: string; version: number; history: unknown[] }>;
      }>("select list_coaching_knowledge($1) value", [org])
    ).rows[0].value.find((x) => x.id === general);
    expect(published).toMatchObject({ title: "General guidance", version: 3 });
    expect(JSON.stringify(published)).not.toContain("Unreviewed replacement");
  });
});

describe("authorized server search", () => {
  it("finds uploaded recording names under the same source permissions", async () => {
    await asUser(agent);
    expect(
      (
        await db.query<{ id: string }>(
          "select id from coaching_search_calls($1,'Recording & literal')",
          [org],
        )
      ).rows.map((row) => row.id),
    ).toEqual([call]);
  });
  it("searches transcripts and contacts without broadening representative scope", async () => {
    await asUser(agent);
    const result = await db.query<{ id: string }>(
      "select id from coaching_search_calls($1,'needle')",
      [org],
    );
    expect(result.rows.map((r) => r.id)).toEqual([call]);
    expect(
      (await db.query("select id from coaching_search_calls($1,'%_')", [org])).rows,
    ).toHaveLength(1);
  });
  it("limits managers to their assigned team and owners to their organization", async () => {
    await asUser(manager);
    expect(
      (await db.query("select id from coaching_search_calls($1,'needle')", [org])).rows,
    ).toHaveLength(1);
    await asUser(owner);
    expect(
      (await db.query("select id from coaching_search_calls($1,'needle')", [org])).rows,
    ).toHaveLength(2);
    await expect(
      db.query("select id from coaching_search_calls($1,'needle')", [otherOrg]),
    ).rejects.toThrow("Verified workspace access");
  });
  it("rejects malformed search rather than changing filters", async () => {
    await asUser(agent);
    await expect(
      db.query("select * from coaching_search_calls($1,$2)", [org, " "]),
    ).rejects.toThrow("200 characters");
    await expect(
      db.query("select * from coaching_search_calls($1,$2)", [org, "x".repeat(201)]),
    ).rejects.toThrow("200 characters");
  });
});

describe("durable interpretation dispute", () => {
  let disputeId: string;
  it("lets a representative flag their own event idempotently without editing it", async () => {
    await asUser(agent);
    const first = await db.query<{ id: string; version: number }>(
      "select (open_coaching_dispute($1,'Please check the context')).*",
      [event],
    );
    disputeId = first.rows[0].id;
    expect(first.rows[0].version).toBe(1);
    const second = await db.query<{ id: string; reason: string }>(
      "select (open_coaching_dispute($1,'Retry')).*",
      [event],
    );
    expect(second.rows[0]).toMatchObject({ id: disputeId, reason: "Please check the context" });
    expect(
      (
        await db.query<{ assessment: { interpretation: string } }>(
          "select assessment from coaching_behavior_events where id=$1",
          [event],
        )
      ).rows[0].assessment.interpretation,
    ).toBe("Original reading");
  });
  it("does not expose private peer events or disputes", async () => {
    await asUser(peer);
    await expect(
      db.query("select open_coaching_dispute($1,'Private peer')", [event]),
    ).rejects.toThrow("Source evidence is unavailable");
    expect((await db.query("select * from coaching_behavior_disputes")).rows).toHaveLength(0);
  });
  it("requires an authorized manager, a valid transition and the current version", async () => {
    await asUser(agent);
    await expect(
      db.query("select review_coaching_dispute($1,1,'under_review','Checking')", [disputeId]),
    ).rejects.toThrow("manager review");
    await asUser(manager);
    await expect(
      db.query("select review_coaching_dispute($1,1,'corrected','Skip review')", [disputeId]),
    ).rejects.toThrow("Invalid dispute transition");
    await db.query("select review_coaching_dispute($1,1,'under_review','Checking the source')", [
      disputeId,
    ]);
    await expect(
      db.query("select review_coaching_dispute($1,1,'corrected','Stale')", [disputeId]),
    ).rejects.toThrow("Dispute changed");
    await db.query(
      "select review_coaching_dispute($1,2,'corrected','Context changes this interpretation')",
      [disputeId],
    );
    await db.exec("reset role");
    expect(
      (
        await db.query(
          "select * from coaching_audit_log where entity_type='coaching_behavior_disputes'",
        )
      ).rows,
    ).toHaveLength(3);
  });
  it("enforces MFA in search and dispute submission", async () => {
    await db.exec("reset role");
    await db.query("insert into auth.mfa_factors values($1,'verified')", [agent]);
    await asUser(agent);
    await expect(
      db.query("select * from coaching_search_calls($1,'needle')", [org]),
    ).rejects.toThrow("Verified workspace access");
    await expect(
      db.query("select open_coaching_dispute($1,'MFA incomplete')", [event]),
    ).rejects.toThrow("Source evidence is unavailable");
    await asUser(agent, "aal2");
    expect(
      (await db.query("select * from coaching_search_calls($1,'needle')", [org])).rows,
    ).toHaveLength(1);
  });
});

describe("immutable publication and zoned schedules", () => {
  it("preserves completed content while allowing delivery metadata updates", async () => {
    await db.exec("reset role");
    await expect(
      db.query("update coaching_reports set report='{}' where id=$1", [report]),
    ).rejects.toThrow("immutable");
    await expect(
      db.query("update coaching_reports set period_end='2026-11-09' where id=$1", [report]),
    ).rejects.toThrow("immutable");
    await db.query("update coaching_reports set delivered_at=now() where id=$1", [report]);
  });
  it("preserves Monday 08:00 across spring and fall daylight-saving changes", async () => {
    await db.exec("reset role");
    const spring = await db.query<{ at: string }>(
      "select next_coaching_report_occurrence('2026-03-02T13:00Z','weekly','America/New_York','2026-03-02T13:01Z')::text as at",
    );
    expect(spring.rows[0].at).toContain("2026-03-09 12:00:00");
    const fall = await db.query<{ at: string }>(
      "select next_coaching_report_occurrence('2026-10-26T12:00Z','weekly','America/New_York','2026-10-26T12:01Z')::text as at",
    );
    expect(fall.rows[0].at).toContain("2026-11-02 13:00:00");
  });
  it("saves only authorized schedules and rejects stale edits", async () => {
    await asUser(manager);
    await expect(
      db.query(
        "select save_coaching_report_schedule($1,$2,7,'weekly','America/New_York','2030-01-07T08:00')",
        [org, peerRep],
      ),
    ).rejects.toThrow("manager access");
    const s = await db.query<{ id: string; version: number }>(
      "select (save_coaching_report_schedule($1,$2,7,'weekly','America/New_York','2030-01-07T08:00')).*",
      [org, rep],
    );
    await expect(
      db.query(
        "select save_coaching_report_schedule($1,$2,7,'weekly','America/New_York',null,$3,0,false)",
        [org, rep, s.rows[0].id],
      ),
    ).rejects.toThrow("Schedule changed");
    await db.query(
      "select save_coaching_report_schedule($1,$2,7,'weekly','America/New_York',null,$3,1,false)",
      [org, rep, s.rows[0].id],
    );
  });
  it("rejects nonexistent local times and unprivileged queue completion", async () => {
    await asUser(manager);
    await expect(
      db.query(
        "select save_coaching_report_schedule($1,$2,7,'daily','America/New_York','2030-03-10T02:30')",
        [org, rep],
      ),
    ).rejects.toThrow("local time does not exist");
    await expect(
      db.query("select finish_coaching_report_schedule($1,$2,$3,null)", [id(90), id(91), report]),
    ).rejects.toThrow("permission denied");
  });
});

describe("invitation acceptance", () => {
  const names = async () =>
    (await db.query("select * from pending_coaching_invitation_names()")).rows;
  const invited = id(15),
    revokedTarget = id(16);
  const email = (user: string) => `account-${user}@example.com`;
  async function issue(target: string) {
    await db.exec("reset role");
    return (
      await db.query<{ value: { invitation_id: string; status: string } }>(
        "select issue_coaching_invitation($1,$2,$3,'member',$4,$5,'Invited agent') value",
        [org, target, email(target), manager, id(60)],
      )
    ).rows[0].value;
  }
  it("does not grant membership before acceptance and rejects expired invitations", async () => {
    await db.exec("reset role");
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at) values($1,$2,now()),($3,$4,now())",
      [invited, email(invited), revokedTarget, email(revokedTarget)],
    );
    const i = await issue(invited);
    expect(i.status).toBe("invited");
    expect(
      (
        await db.query(
          "select * from organization_members where organization_id=$1 and user_id=$2",
          [org, invited],
        )
      ).rows,
    ).toHaveLength(0);
    await db.query(
      "update coaching_invitations set expires_at=now()-interval '1 second' where id=$1",
      [i.invitation_id],
    );
    await asUser(invited);
    expect(await names()).toEqual([]);
    expect(
      (
        await db.query<{ value: { status: string } }>(
          "select accept_coaching_invitation($1) value",
          [i.invitation_id],
        )
      ).rows[0].value.status,
    ).toBe("expired");
  });
  it("reissues a new single-use invitation and binds the actual auth identity and team", async () => {
    const i = await issue(invited);
    await asUser(peer);
    expect(await names()).toEqual([]);
    expect(
      (
        await db.query<{ value: { status: string } }>(
          "select accept_coaching_invitation($1) value",
          [i.invitation_id],
        )
      ).rows[0].value.status,
    ).toBe("unavailable");
    await asUser(invited);
    expect(await names()).toEqual([
      { invitation_id: i.invitation_id, workspace_name: "Inviting workspace" },
    ]);
    const accepted = (
      await db.query<{ value: { status: string; organization_id: string; rep_id: string } }>(
        "select accept_coaching_invitation($1) value",
        [i.invitation_id],
      )
    ).rows[0].value;
    expect(accepted).toMatchObject({ status: "accepted", organization_id: org });
    expect(accepted.rep_id).toBeTruthy();
    expect(await names()).toEqual([]);
    expect(
      (
        await db.query<{ value: { status: string } }>(
          "select accept_coaching_invitation($1) value",
          [i.invitation_id],
        )
      ).rows[0].value.status,
    ).toBe("already_accepted");
    await db.exec("reset role");
    expect(
      (
        await db.query(
          "select * from organization_members where organization_id=$1 and user_id=$2",
          [org, invited],
        )
      ).rows,
    ).toHaveLength(1);
  });
  it("rechecks inviter authorization at acceptance and never transfers a mismatched email identity", async () => {
    const i = await issue(revokedTarget);
    await db.query(
      "update organization_members set role='member' where user_id=$1 and organization_id=$2",
      [manager, org],
    );
    await asUser(revokedTarget);
    expect(await names()).toEqual([]);
    expect(
      (
        await db.query<{ value: { status: string } }>(
          "select accept_coaching_invitation($1) value",
          [i.invitation_id],
        )
      ).rows[0].value.status,
    ).toBe("revoked");
    await db.exec("reset role");
    await db.query(
      "update organization_members set role='manager' where user_id=$1 and organization_id=$2",
      [manager, org],
    );
    await expect(
      db.query(
        "select issue_coaching_invitation($1,$2,'wrong@example.com','member',$3,$4,'Agent')",
        [org, revokedTarget, manager, id(60)],
      ),
    ).rejects.toThrow("identity does not match");
  });
});

describe("reviewed action execution and threshold monitors", () => {
  let definition: string;
  it("prepares a review without assigning, then executes exactly once with the original key", async () => {
    await db.exec("reset role");
    definition = (
      await db.query<{ id: string }>(
        "select id from coaching_behavior_definitions where organization_id=$1 limit 1",
        [org],
      )
    ).rows[0].id;
    const before = (
      await db.query<{ n: number }>("select count(*)::integer n from coaching_objectives")
    ).rows[0].n;
    await asUser(manager);
    const action = (
      await db.query<{
        value: { id: string; idempotencyKey: string; status: string; version: number };
      }>("select prepare_coaching_action($1,'assign-objective',$2) value", [
        org,
        JSON.stringify({ definitionId: definition, participantIds: [rep] }),
      ])
    ).rows[0].value;
    expect(action).toMatchObject({ status: "review", version: 1 });
    await db.exec("reset role");
    expect(
      (await db.query<{ n: number }>("select count(*)::integer n from coaching_objectives")).rows[0]
        .n,
    ).toBe(before);
    await asUser(manager);
    await expect(
      db.query("select execute_coaching_action($1,$2,1,$3)", [org, action.id, id(999)]),
    ).rejects.toThrow("unavailable");
    await expect(
      db.query("select execute_coaching_action($1,$2,2,$3)", [
        org,
        action.id,
        action.idempotencyKey,
      ]),
    ).rejects.toThrow("Action changed");
    const execute = () =>
      db.query<{ value: { status: string } }>("select execute_coaching_action($1,$2,1,$3) value", [
        org,
        action.id,
        action.idempotencyKey,
      ]);
    expect((await execute()).rows[0].value.status).toBe("success");
    expect((await execute()).rows[0].value.status).toBe("success");
    await db.exec("reset role");
    expect(
      (await db.query<{ n: number }>("select count(*)::integer n from coaching_objectives")).rows[0]
        .n,
    ).toBe(before + 1);
  });
  it("rejects a changed evidence sample between review and confirmation", async () => {
    await asUser(manager);
    const action = (
      await db.query<{ value: { id: string; idempotencyKey: string } }>(
        "select prepare_coaching_action($1,'assign-objective',$2) value",
        [org, JSON.stringify({ definitionId: definition, participantIds: [rep] })],
      )
    ).rows[0].value;
    await sampleEvents(4000, 2, 1, new Date(Date.now() - 5 * 60000).toISOString());
    await asUser(manager);
    await expect(
      db.query("select execute_coaching_action($1,$2,1,$3)", [
        org,
        action.id,
        action.idempotencyKey,
      ]),
    ).rejects.toThrow("Baseline evidence changed");
  });
  it("emits one notification per threshold crossing and respects muted types", async () => {
    const monitor = id(700);
    await asUser(agent, "aal2");
    await db.query("select save_coaching_monitor($1,$2,0,$3,$4)", [
      org,
      monitor,
      JSON.stringify({
        definitionId: definition,
        participantIds: [rep],
        windowDays: 30,
        threshold: 0.99,
        reviewed: true,
      }),
      id(701),
    ]);
    expect((await db.query("select * from coaching_behavior_monitors")).rows).toHaveLength(1);
    await expect(db.query("select evaluate_coaching_monitors()")).rejects.toThrow(
      "permission denied",
    );
    await db.exec("reset role");
    expect((await db.query<{ n: number }>("select evaluate_coaching_monitors() n")).rows[0].n).toBe(
      1,
    );
    expect((await db.query<{ n: number }>("select evaluate_coaching_monitors() n")).rows[0].n).toBe(
      0,
    );
    expect(
      (await db.query("select * from notifications where type='coaching_monitor'")).rows,
    ).toHaveLength(1);
    await db.query(
      "insert into coaching_notification_preferences values($1,array['coaching_monitor'])",
      [agent],
    );
    await db.query("update coaching_behavior_monitors set last_state='above' where id=$1", [
      monitor,
    ]);
    expect((await db.query<{ n: number }>("select evaluate_coaching_monitors() n")).rows[0].n).toBe(
      0,
    );
    expect(
      (await db.query("select * from notifications where type='coaching_monitor'")).rows,
    ).toHaveLength(1);
  });
});

describe("immutable team publication identity", () => {
  const teamId = id(800),
    publication = id(805);
  const document = (headline: string) =>
    JSON.stringify({
      headline,
      patterns: [],
      strength: null,
      drill: {
        focus: "Inspect source evidence",
        line_to_practice: "Ask one clarifying question",
        guideline_code: null,
      },
      since_last: null,
      strip: [],
    });
  async function insertReport(reportId: string, repId: string, callId: string, headline: string) {
    await db.exec("reset role");
    await db.query(
      "insert into coaching_reports(id,organization_id,rep_id,status,report,input,call_ids,call_count,period_start,period_end,window_start,window_end,completed_at) values($1,$2,$3,'completed',$4,'{}',array[$5::uuid],1,'2026-11-01','2026-11-08','2026-11-01T00:00Z','2026-11-08T00:00Z',now())",
      [reportId, org, repId, document(headline), callId],
    );
  }
  it("pins exact rep snapshots, a frozen roster and deduplicated call coverage", async () => {
    await db.exec("reset role");
    await db.query(
      "insert into coaching_teams(id,organization_id,manager_id,rep_ids,name) values($1,$2,$3,array[$4::uuid,$5::uuid],'Saved team')",
      [teamId, org, owner, rep, peerRep],
    );
    await insertReport(id(801), rep, call, "Original A");
    await insertReport(id(802), peerRep, id(41), "Original B");
    await asUser(manager);
    await expect(
      db.query("select publish_coaching_team_report($1,$2,$3,'2026-11-01','2026-11-08',true,$4)", [
        org,
        publication,
        teamId,
        id(806),
      ]),
    ).rejects.toThrow("team manager");
    await asUser(owner);
    const input = [org, publication, teamId, id(806)];
    const first = (
      await db.query<{
        value: {
          id: string;
          version: number;
          callCount: number;
          alignedWindows: boolean;
          reports: Array<{ id: string }>;
          roster: unknown[];
        };
      }>(
        "select publish_coaching_team_report($1,$2,$3,'2026-11-01','2026-11-08',true,$4) value",
        input,
      )
    ).rows[0].value;
    expect(first).toMatchObject({
      id: publication,
      version: 1,
      callCount: 2,
      alignedWindows: true,
    });
    expect(first.reports.map((r) => r.id)).toEqual([id(801), id(802)]);
    expect(first.roster).toHaveLength(2);
    const replay = (
      await db.query<{ value: unknown }>(
        "select publish_coaching_team_report($1,$2,$3,'2026-11-01','2026-11-08',true,$4) value",
        input,
      )
    ).rows[0].value;
    expect(replay).toEqual(first);
  });
  it("does not rewrite an archive when new rep reports or roster changes arrive", async () => {
    await insertReport(id(803), rep, call, "Later replacement");
    await db.query("update coaching_teams set rep_ids=array[$1::uuid] where id=$2", [rep, teamId]);
    await asUser(owner);
    const frozen = (
      await db.query<{
        value: { reports: Array<{ id: string; report: { headline: string } }>; roster: unknown[] };
      }>("select coaching_team_publication($1,$2) value", [org, publication])
    ).rows[0].value;
    expect(frozen.roster).toHaveLength(2);
    expect(frozen.reports.map((r) => r.id)).toEqual([id(801), id(802)]);
    expect(frozen.reports[0].report.headline).toBe("Original A");
    await db.exec("reset role");
    await expect(
      db.query("update coaching_team_publications set title='Rewrite' where id=$1", [publication]),
    ).rejects.toThrow("immutable");
  });
  it("does not expose team publication counts or content to a rep", async () => {
    await asUser(agent, "aal2");
    expect(
      (
        await db.query<{ value: unknown }>("select coaching_team_publication($1,$2) value", [
          org,
          publication,
        ])
      ).rows[0].value,
    ).toBeNull();
    expect(
      (
        await db.query<{ value: unknown[] }>("select list_coaching_team_publications($1) value", [
          org,
        ])
      ).rows[0].value,
    ).toEqual([]);
  });
});
