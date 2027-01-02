// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- SQL fixtures exercise dynamic JSON RPC responses. */
import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const org = id(1),
  otherOrg = id(2),
  owner = id(3),
  agent = id(4),
  peer = id(5),
  rep = id(6),
  peerRep = id(7),
  call = id(8),
  transcript = id(9),
  oldDefinition = id(10);
let db: PGlite;
const source = {
  transcript_text: "Buyer: We need fewer missed follow-ups.\nRep: What process do you use?",
  structured_turns: null,
  resolved_turns: [
    {
      turn_id: 0,
      speaker: "customer",
      text: "We need fewer missed follow-ups.",
      start_s: null,
      end_s: null,
    },
    { turn_id: 1, speaker: "rep", text: "What process do you use?", start_s: null, end_s: null },
  ],
};
const observation = {
  key: "discovery",
  anchor: 0,
  observed: true,
  stage: "discovery",
  opportunity: "Buyer explains a process problem",
  explanation: "Rep asks about the process",
  confidence: "high",
  context: [source.resolved_turns[0]],
  rep: [source.resolved_turns[1]],
  buyer: [source.resolved_turns[0]],
};
const chunk = (observations: unknown[] = [observation], turns = [0, 1]) => ({
  version: "canonical-v1",
  complete: true,
  covered_turn_ids: turns,
  observations,
  withheld: 0,
  models: ["fixture"],
});
async function system() {
  await db.exec("reset role");
}
async function asUser(user: string) {
  await system();
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec("set role authenticated");
}
async function claim(chunks = 1, force = false) {
  await system();
  return (
    await db.query<{ value: any }>("select claim_coaching_canonical($1,$2,$3,$4,$5) value", [
      call,
      transcript,
      source,
      chunks,
      force,
    ])
  ).rows[0].value;
}
async function save(lease: any, index = 0, result = chunk()) {
  return (
    await db.query<{ value: any }>("select complete_coaching_canonical_chunk($1,$2,$3,$4) value", [
      lease.jobId,
      lease.token,
      index,
      result,
    ])
  ).rows[0].value;
}
async function landscape() {
  return (
    await db.query<{ value: any }>(
      "select coaching_behavior_landscape($1,'2026-12-01','2027-01-01',$2) value",
      [org, rep],
    )
  ).rows[0].value;
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create table auth.users(id uuid primary key); create table organizations(id uuid primary key); create table organization_members(organization_id uuid,user_id uuid,role text);
  create table reps(id uuid primary key,organization_id uuid,user_id uuid); create table calls(id uuid primary key,organization_id uuid,rep_id uuid,started_at timestamptz,created_at timestamptz default '2026-12-02',metadata jsonb default '{}');
  create table call_transcripts(id uuid primary key,organization_id uuid,call_id uuid,transcript_text text,structured_turns jsonb,structured_meta jsonb,created_at timestamptz default now());
  create function coaching_session_verified() returns boolean language sql stable as $$select auth.uid() is not null$$;
  create function is_org_member(org uuid,actor uuid) returns boolean language sql stable security definer as $$select exists(select 1 from organization_members where organization_id=org and user_id=actor)$$;
  create function is_org_admin(org uuid,actor uuid) returns boolean language sql stable security definer as $$select exists(select 1 from organization_members where organization_id=org and user_id=actor and role='owner')$$;
  create function coaching_can_view_rep(org uuid,rep uuid) returns boolean language sql stable security definer as $$select exists(select 1 from reps where id=rep and organization_id=org and (user_id=auth.uid() or is_org_admin(org,auth.uid())))$$;
  create function coaching_can_manage_rep(org uuid,rep uuid) returns boolean language sql stable security definer as $$select is_org_admin(org,auth.uid())$$;
  create function coaching_can_view_call(org uuid,target uuid) returns boolean language sql stable security definer as $$select exists(select 1 from calls where id=target and organization_id=org and (is_org_admin(org,auth.uid()) or coaching_can_view_rep(org,rep_id)))$$;
  create table coaching_behavior_definitions(id uuid primary key default gen_random_uuid(),organization_id uuid references organizations,behavior_key text,version integer,label text,definition text,source_family text check(source_family in ('discovery_recommendation','objection_resolution','commitment_next_step')),source_stages text[] default '{}',minimum_events integer,minimum_calls integer,approved_by uuid not null references auth.users,unique(organization_id,behavior_key,version));
  create function measure_coaching_behavior(p_definition uuid,p_reps uuid[],p_start timestamptz,p_end timestamptz) returns jsonb language sql as $$select '{"legacy":true}'::jsonb$$;
  insert into auth.users values('${owner}'),('${agent}'),('${peer}'); insert into organizations values('${org}'),('${otherOrg}');
  insert into organization_members values('${org}','${owner}','owner'),('${org}','${agent}','member'),('${org}','${peer}','member');
  insert into reps values('${rep}','${org}','${agent}'),('${peerRep}','${org}','${peer}'); insert into calls(id,organization_id,rep_id) values('${call}','${org}','${rep}');
  insert into coaching_behavior_definitions values('${oldDefinition}','${org}','discovery',1,'Old approved mapping','A retained custom mapping','discovery_recommendation','{}',5,3,'${owner}');
  grant usage on schema public,auth to authenticated,service_role;`);
  await db.query(
    "insert into call_transcripts(id,organization_id,call_id,transcript_text) values($1,$2,$3,$4)",
    [transcript, org, call, source.transcript_text],
  );
  await db.exec(readFileSync("supabase/migrations/20261203000001_canonical_behaviors.sql", "utf8"));
  await db.exec(
    readFileSync("supabase/migrations/20261203000002_canonical_source_reads.sql", "utf8"),
  );
  await db.exec(`alter table reps add column created_by uuid;
    create table coaching_teams(organization_id uuid,manager_id uuid,rep_ids uuid[]);
    create table coaching_behavior_monitors(id uuid primary key default gen_random_uuid(),organization_id uuid,user_id uuid,definition_id uuid,participant_ids uuid[],window_days integer,threshold numeric,enabled boolean default true,last_state text default 'unknown',last_checked_at timestamptz,last_crossed_at timestamptz,created_at timestamptz default now());
    create table notifications(user_id uuid,organization_id uuid,type text,message text);`);
  await db.exec(
    readFileSync("supabase/migrations/20261203000003_canonical_source_invalidation.sql", "utf8"),
  );
  await db.exec(`alter table calls add column duration integer; alter table calls add column disposition text;
    alter table calls add column contact_id uuid; create table contacts(id uuid,org_id uuid,first_name text,last_name text,company text);
    alter table reps add column name text default 'Fixture rep';
    create function coaching_search_calls(p_org uuid,p_query text) returns setof calls language sql stable as $$select * from calls where organization_id=p_org and metadata->>'recording_name'=p_query$$;`);
  await db.exec(readFileSync("supabase/migrations/20261205000001_canonical_explorer.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20261215000002_verified_call_state.sql", "utf8"));
  await db.exec(
    readFileSync("supabase/migrations/20261223000004_canonical_job_activity.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/20261224000005_reviewed_practice_scripts.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/20261228000201_canonical_stale_completion.sql", "utf8"),
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});
it("installs five independent versioned defaults with honest provenance and preserves prior definitions", async () => {
  const rows = (
    await db.query<any>(
      "select * from coaching_behavior_definitions where organization_id=$1 and source_family='canonical'",
      [org],
    )
  ).rows;
  expect(rows).toHaveLength(5);
  expect(
    rows.every(
      (row) =>
        row.origin === "product_default" &&
        row.approved_by === null &&
        row.source_version === "canonical-v1",
    ),
  ).toBe(true);
  expect(
    (
      await db.query<any>(
        "select measure_coaching_behavior($1,array[$2::uuid],now()-interval '1 day',now()) sample",
        [oldDefinition, rep],
      )
    ).rows[0].sample,
  ).toEqual({ legacy: true });
});
it("publishes atomically and shows a valid small-sample frequency while withholding a period-change claim", async () => {
  const lease = await claim();
  const result = await save(lease);
  expect(result.state).toBe("completed");
  await asUser(owner);
  const row = (await landscape()).find((row: any) => row.behavior === "discovery");
  expect(row.current).toMatchObject({
    observed: 1,
    eligible: 1,
    calls: 1,
    rateAvailable: true,
    sampleAdequate: false,
  });
  expect(row.comparable).toBe(false);
  const profiles = (
    await db.query<any>("select coaching_canonical_call_profiles($1,array[$2::uuid]) value", [
      org,
      call,
    ])
  ).rows[0].value;
  expect(profiles[0].rows.find((row: any) => row.behavior === "discovery").current).toMatchObject({
    observed: 1,
    eligible: 1,
    rateAvailable: true,
  });
  await system();
  expect((await claim()).state).toBe("completed");
});
it("scopes verified observations once and preserves job state, period, and access checks", async () => {
  await system();
  await db.exec("begin");
  try {
    await db.exec(
      "alter table calls add column excluded_from_metrics boolean default false; alter table reps add column excluded_from_metrics boolean default false;",
    );
    await db.exec(
      readFileSync("supabase/migrations/20261226000001_scoped_coaching_reads.sql", "utf8"),
    );
    const cards = async (ids: string[]) =>
      (
        await db.query<any>("select coaching_canonical_call_profiles($1,$2::uuid[]) value", [
          org,
          ids,
        ])
      ).rows[0].value;
    const explore = async (ids: string[] | null) =>
      (
        await db.query<any>(
          "select coaching_canonical_explorer($1,'2026-12-01','2027-01-01',null,'',null,$2::uuid[]) value",
          [org, ids],
        )
      ).rows[0].value;
    await asUser(agent);
    expect(await cards([])).toEqual([]);
    const rows = await cards([call, call]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(rows[1]);
    expect(rows[0].rows.map((r: any) => r.behavior)).toEqual([
      "discovery",
      "clarification",
      "listening",
      "next-step",
    ]);
    expect(rows[0].rows[0].current).toMatchObject({ observed: 1, eligible: 1 });
    expect(rows[0].rows[1].current).toMatchObject({
      observed: 0,
      eligible: 0,
      eventIds: [],
      rateAvailable: false,
    });
    expect(await explore([])).toMatchObject({ totalCalls: 0, eligibleCalls: 0, sequenceCalls: 0 });
    const all = await explore(null);
    expect(all.rows).toHaveLength(4);
    expect(all.rows[1].examples[0]).toMatchObject({ id: call, observations: 1 });
    expect(all.rows[1].current).toMatchObject({ eligible: 1, observed: 1 });
    await system();
    await db.query("update calls set started_at='2026-11-25' where id=$1", [call]);
    await asUser(agent);
    const moved = await explore(null);
    expect(moved.rows[1].previous.eligible).toBe(1);
    expect(moved.eligibleCalls).toBe(0);
    await system();
    await db.query("update call_transcripts set transcript_text='changed' where id=$1", [
      transcript,
    ]);
    await asUser(owner);
    expect((await cards([call]))[0].rows[0].current.eligible).toBe(0);
    expect((await explore(null)).rows[1].previous.eligible).toBe(0);
    await asUser(peer);
    expect((await explore(null)).totalCalls).toBe(0);
    await db.exec("savepoint denied");
    await expect(cards([call])).rejects.toThrow(/authorized/);
    await db.exec("rollback to denied");
    await expect(
      db.query("select * from coaching_verified_runs($1,array[$2::uuid])", [org, call]),
    ).rejects.toThrow(/permission denied/);
  } finally {
    await db.exec("rollback");
    await system();
  }
});
it("reports job activity separately from retained evidence and releases the retry gate on expiry", async () => {
  await system();
  await db.exec("begin");
  try {
    const profile = async () =>
      (
        await db.query<any>("select coaching_canonical_call_profiles($1,array[$2::uuid]) value", [
          org,
          call,
        ])
      ).rows[0].value[0];
    await asUser(agent);
    const before = await profile();
    expect(before).toMatchObject({ jobActive: false, reviewState: "complete" });
    await claim(1, true);
    for (const user of [owner, agent]) {
      await asUser(user);
      expect(await profile()).toMatchObject({
        jobActive: true,
        status: "processing",
        reviewState: "complete",
        runId: before.runId,
      });
    }
    await system();
    await db.query(
      "update coaching_canonical_jobs set lease_expires_at = now()-interval '1 second' where call_id=$1",
      [call],
    );
    await asUser(owner);
    expect(await profile()).toMatchObject({ jobActive: false, runId: before.runId });
  } finally {
    await db.exec("rollback");
  }
});
it("ends stale completion attempts without republishing or invalidating a newer lease", async () => {
  await system();
  await db.exec("begin");
  try {
    const countRuns = async () =>
      (await db.query<{ n: number }>("select count(*)::int n from coaching_canonical_runs")).rows[0]
        .n;
    const initial = await countRuns();
    const stale = await claim(1, true);
    const superseded = { state: "superseded" };
    expect(await save({ ...stale, jobId: id(998) })).toEqual(superseded);
    expect(await save({ ...stale, token: null })).toEqual(superseded);
    await db.query("update coaching_canonical_jobs set lease_expires_at=now() where id=$1", [
      stale.jobId,
    ]);
    expect(await save(stale)).toEqual(superseded);
    const current = await claim();
    expect(current.state).toBe("acquired");
    expect(await save(stale)).toEqual(superseded);
    expect(await countRuns()).toBe(initial);
    const result = await save(current);
    expect(result.state).toBe("completed");
    expect(await save(current)).toEqual(superseded);
    expect(await claim()).toEqual(result);
    expect(await countRuns()).toBe(initial + 1);
  } finally {
    await db.exec("rollback");
  }
});
it("resumes retained chunks and prevents simultaneous workers from publishing duplicate evidence", async () => {
  const first = await claim(2, true);
  expect((await claim(2)).state).toBe("busy");
  expect((await save(first, 0, chunk([observation], [0]))).state).toBe("processing");
  const second = await claim(2);
  expect(second.chunk).toBe(1);
  const result = await save(second, 1, chunk([], [1]));
  expect(result.state).toBe("completed");
  await asUser(owner);
  expect(
    (await landscape()).find((row: any) => row.behavior === "discovery").current.eligible,
  ).toBe(1);
  await system();
  const run = (
    await db.query<any>("select coverage,models from coaching_canonical_runs where id=$1", [
      result.runId,
    ])
  ).rows[0];
  expect(run.coverage).toMatchObject({ complete: true, chunks: 2, analyzed_turns: 2 });
  expect(run.models).toEqual(["fixture"]);
});
it("distinguishes a measured zero from absent eligibility and excludes disputed readings until upheld", async () => {
  const lease = await claim(1, true);
  await save(lease, 0, chunk([{ ...observation, observed: false }]));
  await asUser(owner);
  const row = (await landscape()).find((row: any) => row.behavior === "discovery");
  expect(row.current).toMatchObject({ observed: 0, eligible: 1, rateAvailable: true });
  const explore = (
    await db.query<any>(
      "select coaching_canonical_explorer($1,'2026-12-01','2027-01-01',$2) value",
      [org, rep],
    )
  ).rows[0].value;
  expect(explore.rows).toHaveLength(5);
  expect(explore.rows.find((r: any) => r.behavior === "discovery")).toMatchObject({
    current: { observed: 0, eligible: 1, rateAvailable: true },
    observedCalls: 0,
    recurring: false,
  });
  expect(explore.rows.find((r: any) => r.behavior === "listening").current).toMatchObject({
    eligible: 0,
    rateAvailable: false,
  });
  expect(
    (await landscape()).find((row: any) => row.behavior === "listening").current,
  ).toMatchObject({ eligible: 0, rateAvailable: false });
  const event = row.current.eventIds[0];
  const dispute = (
    await db.query<any>("select review_coaching_canonical($1,$2,'The source needs review') value", [
      org,
      event,
    ])
  ).rows[0].value;
  expect(
    (await landscape()).find((row: any) => row.behavior === "discovery").current.eligible,
  ).toBe(0);
  await db.query(
    "select review_coaching_canonical($1,$2,'The retained source supports this reading','upheld',$3)",
    [org, event, dispute],
  );
  expect(
    (await landscape()).find((row: any) => row.behavior === "discovery").current.eligible,
  ).toBe(1);
});
it("enforces tenant and peer source scope in both RPCs and direct archive reads", async () => {
  await asUser(peer);
  await expect(
    db.query("select coaching_canonical_call_profiles($1,array[$2::uuid])", [org, call]),
  ).rejects.toThrow("not authorized");
  expect((await db.query("select * from coaching_canonical_runs")).rows).toHaveLength(0);
  await expect(
    db.query("select coaching_behavior_landscape($1,'2026-12-01','2027-01-01',null)", [otherOrg]),
  ).rejects.toThrow("access required");
  await expect(
    db.query("select claim_coaching_canonical($1,$2,$3,1,false)", [call, transcript, source]),
  ).rejects.toThrow("permission denied");
});
it("requires adequate samples for alerts and watches premature responses above the threshold", async () => {
  await system();
  await db.query(
    "insert into coaching_behavior_monitors(organization_id,user_id,definition_id,participant_ids,window_days,threshold) select $1,$2,id,array[$3::uuid],30,0.5 from coaching_behavior_definitions where organization_id=$1 and source_family='canonical' and behavior_key in ('discovery','premature')",
    [org, owner, rep],
  );
  expect((await db.query<any>("select evaluate_coaching_monitors() n")).rows[0].n).toBe(0);
  const text =
    "Buyer: I worry about the commitment.\nRep: Activate the plan today.\nBuyer: I have not decided.\nRep: Let us get your application started.";
  for (let n = 0; n < 3; n++) {
    const callId = id(100 + n),
      transcriptId = id(110 + n),
      runId = id(120 + n);
    await db.query(
      "insert into calls(id,organization_id,rep_id,created_at) values($1,$2,$3,now()-interval '1 day')",
      [callId, org, rep],
    );
    await db.query(
      "insert into call_transcripts(id,organization_id,call_id,transcript_text) values($1,$2,$3,$4)",
      [transcriptId, org, callId, text],
    );
    await db.query(
      "insert into coaching_canonical_runs(id,organization_id,call_id,rep_id,transcript_id,rule_version,call_occurred_at,started_at,source_snapshot,coverage,models) values($1,$2,$3,$4,$5,'canonical-v1',now()-interval '1 day',now(),$6,'{\"complete\":true}','[]')",
      [runId, org, callId, rep, transcriptId, { transcript_text: text, structured_turns: null }],
    );
    for (const anchor of [0, 2])
      await db.query(
        "insert into coaching_canonical_observations(organization_id,run_id,call_id,rep_id,behavior_key,anchor,observed,stage,opportunity,explanation,confidence,evidence) values($1,$2,$3,$4,'premature',$5,true,'decision','Unresolved buyer concern','Rep advances before clarification','high','{}')",
        [org, runId, callId, rep, anchor],
      );
  }
  expect((await db.query<any>("select evaluate_coaching_monitors() n")).rows[0].n).toBe(1);
  expect((await db.query<any>("select message from notifications")).rows[0].message).toContain(
    "crossed above",
  );
  expect((await db.query<any>("select evaluate_coaching_monitors() n")).rows[0].n).toBe(0);
});
it("aggregates full pattern cohorts, exposes real representative spread and respects filters and private sources", async () => {
  await system();
  await db.query(
    "update calls set disposition='follow_up',metadata=metadata||'{\"recording_name\":\"Pattern fixture\"}' where id=any($1::uuid[])",
    [[id(100), id(101), id(102)]],
  );
  await asUser(owner);
  // The preceding monitor fixture timestamps these calls relative to now.
  const get = async (repId: string | null = null, search = "", outcome: string | null = null) =>
    (
      await db.query<any>(
        "select coaching_canonical_explorer($1,now()-interval '30 days',now(),$2,$3,$4) value",
        [org, repId, search, outcome],
      )
    ).rows[0].value;
  const all = await get();
  const premature = all.rows.find((r: any) => r.behavior === "premature");
  expect(premature).toMatchObject({
    current: { observed: 6, eligible: 6 },
    observedCalls: 3,
    recurring: true,
    spread: [{ rep_id: rep, observed: 6, eligible: 6, calls: 3 }],
    outcomes: [{ observed: true, outcome: "follow_up", calls: 3 }],
  });
  expect(premature.examples).toHaveLength(3);
  expect(
    (await get(null, "Pattern fixture", "follow_up")).rows.find(
      (r: any) => r.behavior === "premature",
    ).current.eligible,
  ).toBe(6);
  expect((await get(null, "missing")).totalCalls).toBe(0);
  expect((await get(null, "", "declined")).totalCalls).toBe(0);
  const sources = (
    await db.query<any>(
      "select read_coaching_canonical_sources($1,null,now()-interval '30 days',now(),null,0,'premature','Pattern fixture','follow_up') value",
      [org],
    )
  ).rows[0].value;
  expect(sources.total).toBe(6);
  expect(sources.items.every((r: any) => r.behavior_key === "premature")).toBe(true);
  await asUser(agent);
  expect((await get()).rows.find((r: any) => r.behavior === "premature").current.eligible).toBe(6);
  await expect(get(peerRep)).rejects.toThrow("not authorized");
  await expect(
    db.query("select coaching_canonical_explorer($1,now()-interval '30 days',now())", [otherOrg]),
  ).rejects.toThrow("access required");
});
it("counts a recurring sequence only when all three observations occur in order in the same retained run", async () => {
  await system();
  await db.exec("begin");
  for (let n = 0; n < 2; n++) {
    const callId = id(300 + n),
      transcriptId = id(310 + n),
      runId = id(320 + n);
    await db.query(
      "insert into calls(id,organization_id,rep_id,created_at) values($1,$2,$3,'2026-12-02')",
      [callId, org, rep],
    );
    await db.query(
      "insert into call_transcripts(id,organization_id,call_id,transcript_text) values($1,$2,$3,$4)",
      [transcriptId, org, callId, source.transcript_text],
    );
    await db.query(
      "insert into coaching_canonical_runs(id,organization_id,call_id,rep_id,transcript_id,rule_version,call_occurred_at,started_at,source_snapshot,coverage,models) values($1,$2,$3,$4,$5,'canonical-v1','2026-12-02',now(),$6,'{\"complete\":true}','[]')",
      [runId, org, callId, rep, transcriptId, source],
    );
    for (const [index, key] of ["discovery", "listening", "next-step"].entries()) {
      await db.query(
        "insert into coaching_canonical_observations(organization_id,run_id,call_id,rep_id,behavior_key,anchor,observed,stage,opportunity,explanation,confidence,evidence) values($1,$2,$3,$4,$5,$6,true,'decision','Fixture opportunity','Fixture evidence','high',$7)",
        [
          org,
          runId,
          callId,
          rep,
          key,
          n === 0 ? index : 2 - index,
          {
            rep: source.resolved_turns.slice(1),
            buyer: source.resolved_turns.slice(0, 1),
            context: source.resolved_turns,
          },
        ],
      );
    }
  }
  await asUser(owner);
  const result = (
    await db.query<any>(
      "select coaching_canonical_explorer($1,'2026-12-01','2026-12-03',null,'',null,$2::uuid[]) value",
      [org, [id(300), id(301)]],
    )
  ).rows[0].value;
  expect(result.sequenceCalls).toBe(1);
  expect(result.totalCalls).toBe(2);
  await system();
  await db.exec("rollback");
});
it("rejects a changed transcript before publishing and stops stale source rates from being current", async () => {
  const lease = await claim(1, true);
  await db.query("update call_transcripts set transcript_text='Changed source' where id=$1", [
    transcript,
  ]);
  expect(await save(lease)).toEqual({ state: "superseded" });
  await asUser(owner);
  expect(
    (await landscape()).find((row: any) => row.behavior === "discovery").current.eligible,
  ).toBe(0);
});
