// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  loadOutcomeSignal,
  type OutcomeSignal,
} from "../../../supabase/functions/_shared/coaching/outcome-signal";

const id = (n: number) => `a0050000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const org = id(1),
  foreignOrg = id(2),
  rep = id(3),
  otherRep = id(4),
  actor = id(5);
const target = id(6),
  targetBuyer = id(7);
const callId = (n: number) => id(100 + n);
const buyerId = (n: number) => id(200 + n);
const runId = (n: number) => id(300 + n);
const eventId = (n: number) => id(400 + n);
const leadId = (n: number) => id(500 + n);
const context = {
  industry: "Fixture",
  offer: "Service",
  goal: "",
  buyer: "",
  playbook: "",
  wins: "",
  enabled: true,
};
const split = "2026-02-15T12:00:00Z";
const asOf = "2026-03-15T12:00:00Z";
const expected: OutcomeSignal = {
  skill: "discovery",
  wins: 9,
  total: 12,
  comparisonWins: 3,
  comparisonTotal: 12,
};
const structured = [{ turnId: 0, speaker: "rep", text: "Fixture" }];
let db: PGlite;

function migration(name: string) {
  return readFileSync("supabase/migrations/" + name, "utf8");
}
async function value<T>(sql: string, parameters: unknown[]) {
  return (await db.query<{ result: T }>(sql, parameters)).rows[0].result;
}
const signal = (orgId = org, repId = rep, call = target, version = 1) =>
  value<OutcomeSignal | null>("select coaching_outcome_signal($1,$2,$3,$4) result", [
    orgId,
    repId,
    call,
    version,
  ]);
type Report = {
  trainingSelectedSkill: string | null;
  rows: {
    skill: string;
    trainingTotal: number;
    holdoutTotal: number;
    holdoutScored: number;
    holdoutWins: number | null;
    behaviorBrier: number | null;
    pooledBrier: number | null;
    state: string;
  }[];
};
const report = (cutoff = asOf) =>
  value<Report | null>("select coaching_outcome_evaluation($1,$2,$3,$4,$5) result", [
    org,
    rep,
    1,
    split,
    cutoff,
  ]);
async function insertExample(
  n: number,
  performed: boolean,
  won: boolean,
  options: {
    orgId?: string;
    repId?: string;
    buyer?: string;
    validation?: boolean;
  } = {},
) {
  const { orgId = org, repId = rep, buyer = buyerId(n), validation = false } = options;
  const at = validation ? "2026-02-20" : "2026-01-10";
  const reviewed = validation ? "2026-02-21" : "2026-01-11";
  const closed = validation ? "2026-02-28" : "2026-01-20";
  const recorded = validation ? "2026-03-01" : "2026-01-21";
  await db.query("insert into contacts(id,org_id) values($1,$2) on conflict do nothing", [
    buyer,
    orgId,
  ]);
  await db.query(
    "insert into calls(id,organization_id,rep_id,contact_id,started_at,created_at) values($1,$2,$3,$4,$5,$5)",
    [callId(n), orgId, repId, buyer, at],
  );
  await db.query(
    "insert into leads(id,organization_id,contact_id,external_source,external_id) values($1,$2,$3,'salesforce',$4)",
    [leadId(n), orgId, buyer, "deal-" + n],
  );
  await db.query(
    `insert into coaching_sales_links(organization_id,call_id,lead_id,rep_id,buyer_at_link,
       provider,external_id,linked_by,linked_at) values($1,$2,$3,$4,$5,'salesforce',$6,$7,$8)`,
    [orgId, callId(n), leadId(n), repId, buyer, "deal-" + n, actor, reviewed],
  );
  await db.query(
    `insert into coaching_sales_facts(organization_id,lead_id,provider,external_id,changed_at,
       recorded_at,status,close_day) values($1,$2,'salesforce',$3,$4,$5,$6,$4::timestamptz::date)`,
    [orgId, leadId(n), "deal-" + n, closed, recorded, won ? "won" : "lost"],
  );
  await db.query(
    "insert into call_transcripts(id,organization_id,call_id,transcript_text,structured_turns,created_at) values($1,$2,$3,'synthetic',$5,$4)",
    [id(600 + n), orgId, callId(n), at, JSON.stringify(structured)],
  );
  await db.query(
    `insert into coaching_canonical_runs(id,organization_id,call_id,rep_id,transcript_id,rule_version,
       call_occurred_at,started_at,completed_at,source_snapshot,coverage,models)
       values($1,$2,$3,$4,$5,'canonical-v1',$6,$7,$7,$8,
       '{"complete":true,"withheld":0}','[]')`,
    [
      runId(n),
      orgId,
      callId(n),
      repId,
      id(600 + n),
      at,
      reviewed,
      { transcript_text: "synthetic", structured_turns: structured, sales_context_version: 1 },
    ],
  );
  await db.query(
    `insert into coaching_canonical_observations(id,organization_id,run_id,call_id,rep_id,
       behavior_key,anchor,observed,stage,opportunity,explanation,confidence,evidence)
       values($1,$2,$3,$4,$5,'discovery',0,$6,'discovery','Fixture','Fixture','high','{}')`,
    [eventId(n), orgId, runId(n), callId(n), repId, performed],
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table auth.users(id uuid primary key);
    create table organizations(id uuid primary key);
    create table organization_members(organization_id uuid,user_id uuid,role text);
    create function public.coaching_session_verified() returns boolean language sql as $$ select true $$;
    create table reps(id uuid primary key,organization_id uuid,excluded_from_metrics boolean not null default false);
    create table contacts(id uuid primary key,org_id uuid,external_source text,external_id text);
    create table calls(id uuid primary key,organization_id uuid,rep_id uuid,contact_id uuid,started_at timestamptz,
      created_at timestamptz,excluded_from_metrics boolean not null default false,provider text,metadata jsonb,disposition text);
    create table leads(id uuid primary key,organization_id uuid,contact_id uuid,external_source text,external_id text);
    create table calendar_events(id uuid primary key);
    create table call_transcripts(id uuid primary key,organization_id uuid,call_id uuid,
      transcript_text text,structured_turns jsonb,created_at timestamptz,speaker_segments jsonb default '[]');
    grant usage on schema public to anon,authenticated,service_role;
  `);
  const canonical = migration("20261203000001_canonical_behaviors.sql");
  await db.exec(
    canonical.slice(
      canonical.indexOf("create table public.coaching_canonical_runs("),
      canonical.indexOf("alter table public.coaching_canonical_runs enable"),
    ),
  );
  const sales = migration("20261224000002_sales_evidence.sql");
  await db.exec(sales.slice(0, sales.indexOf("-- The caller must already be an administrator")));
  await db.exec(migration("20261225000001_sales_context.sql"));
  await db.exec(migration("20261227000031_verified_outcome_learning.sql"));
  await db.query("insert into organizations values($1),($2)", [org, foreignOrg]);
  await db.query("insert into auth.users values($1)", [actor]);
  await db.query("insert into reps(id,organization_id) values($1,$2),($3,$4)", [
    rep,
    org,
    otherRep,
    foreignOrg,
  ]);
  await db.query("insert into contacts(id,org_id) values($1,$2)", [targetBuyer, org]);
  await db.query(
    `insert into calls(id,organization_id,rep_id,contact_id,started_at,created_at)
    values($1,$2,$3,$4,$5,$5)`,
    [target, org, rep, targetBuyer, split],
  );
  await db.query(
    `insert into sales_context_versions(organization_id,version,context,created_by,created_at)
    values($1,1,$3,$4,'2026-01-01'),($2,1,$3,$4,'2026-01-01')`,
    [org, foreignOrg, context, actor],
  );
  await db.exec("begin");
  for (let n = 1; n <= 24; n++) await insertExample(n, n <= 12, n <= 9 || (n >= 13 && n <= 15));
  await insertExample(25, true, true, { validation: true });
  await insertExample(26, false, false, { validation: true });
  await insertExample(27, false, true, { validation: true, buyer: buyerId(1) });
  await insertExample(28, true, false, { orgId: foreignOrg, repId: otherRep });
  await db.exec("commit");
}, 30000);

afterAll(async () => db?.close());
beforeEach(async () => {
  await db.exec("begin");
});
afterEach(async () => {
  await db.exec("rollback");
});

it("returns one descriptive same-rep signal from linked terminal deals", async () => {
  expect(await signal()).toEqual(expected);
  // A second event in the same deal does not create a second outcome.
  await db.query(
    `insert into coaching_canonical_observations
    select $1,organization_id,run_id,call_id,rep_id,behavior_key,1,observed,stage,
      opportunity,explanation,confidence,evidence from coaching_canonical_observations where id=$2`,
    [id(800), eventId(1)],
  );
  expect(await signal()).toEqual(expected);
});

it("requires service privilege and rejects mismatched tenants and representatives", async () => {
  expect(await signal(foreignOrg, otherRep, target)).toBeNull();
  expect(await signal(org, otherRep, target)).toBeNull();
  expect(await report()).not.toBeNull();
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`savepoint deny; set local role ${role}`);
    await expect(signal()).rejects.toMatchObject({ code: "42501" });
    await db.exec("rollback to savepoint deny");
    await db.exec(`savepoint deny_report; set local role ${role}`);
    await expect(report()).rejects.toMatchObject({ code: "42501" });
    await db.exec("rollback to savepoint deny_report");
  }
  await db.exec("savepoint service_access; set local role service_role");
  expect(await signal()).toEqual(expected);
  expect(await report()).not.toBeNull();
  await expect(
    value("select * from coaching_outcome_examples($1,$2,1,'2026-01-01',$3,$3,null)", [
      org,
      rep,
      split,
    ]),
  ).rejects.toMatchObject({ code: "42501" });
  await db.exec("rollback to savepoint service_access");
});

it.each([
  [
    "missing verified link despite a won disposition",
    "update calls set disposition='won' where id=$1; delete from coaching_sales_links where call_id=$1",
  ],
  [
    "unlinked lead contact",
    "update leads set contact_id=null where id=(select lead_id from coaching_sales_links where call_id=$1)",
  ],
  ["revoked link", "update coaching_sales_links set removed_at='2026-02-13' where call_id=$1"],
  [
    "fact received after prediction",
    "update coaching_sales_facts set recorded_at='2026-03-01' where lead_id=(select lead_id from coaching_sales_links where call_id=$1)",
  ],
  [
    "link created after prediction",
    "update coaching_sales_links set linked_at='2026-03-01' where call_id=$1",
  ],
  [
    "missing actual close time",
    "update coaching_sales_facts set close_day=null where lead_id=(select lead_id from coaching_sales_links where call_id=$1)",
  ],
  [
    "close before the call",
    "update coaching_sales_facts set close_day='2026-01-08' where lead_id=(select lead_id from coaching_sales_links where call_id=$1)",
  ],
  [
    "non-terminal abandonment",
    "update coaching_sales_facts set status='abandoned' where lead_id=(select lead_id from coaching_sales_links where call_id=$1)",
  ],
  [
    "run written after the close",
    "update coaching_canonical_runs set completed_at='2026-01-22' where call_id=$1",
  ],
  [
    "legacy run missing the profile receipt",
    "update coaching_canonical_runs set source_snapshot=source_snapshot-'sales_context_version' where call_id=$1",
  ],
  [
    "wrong profile receipt",
    "update coaching_canonical_runs set source_snapshot=source_snapshot||'{\"sales_context_version\":2}' where call_id=$1",
  ],
  [
    "partial behavior review",
    "update coaching_canonical_runs set coverage=coverage||'{\"withheld\":1}' where call_id=$1",
  ],
  ["excluded call", "update calls set excluded_from_metrics=true where id=$1"],
])("abstains when the minimum is lost to %s", async (_reason, sql) => {
  for (const statement of sql.split("; ")) await db.query(statement, [callId(1)]);
  expect(await signal()).toBeNull();
});

it("rejects mixed evidence, unresolved disputes, and a buyer shared with the target", async () => {
  await db.query(
    `insert into coaching_canonical_observations
    select $1,organization_id,run_id,call_id,rep_id,behavior_key,1,false,stage,
      opportunity,explanation,confidence,evidence from coaching_canonical_observations where id=$2`,
    [id(801), eventId(1)],
  );
  expect(await signal()).toBeNull();
  await db.query("delete from coaching_canonical_observations where id=$1", [id(801)]);
  await db.query(
    `insert into coaching_canonical_disputes(organization_id,event_id,opened_by,reason,created_at)
    values($1,$2,$3,'Fixture dispute','2026-02-01')`,
    [org, eventId(1), actor],
  );
  expect(await signal()).toBeNull();
  await db.query(
    "update coaching_canonical_disputes set status='upheld',resolved_at='2026-02-02' where event_id=$1",
    [eventId(1)],
  );
  expect(await signal()).toEqual(expected);
  await db.query("update calls set contact_id=$1 where id=$2", [buyerId(1), target]);
  expect(await signal()).toBeNull();
});

it.each([[null], [[]]])(
  "withholds legacy speaker evidence unless the saved segments still match (%j)",
  async (legacyTurns) => {
    const segments = [{ speaker: "rep", text: "Fixture", start: 0 }];
    await db.query(
      "update call_transcripts set structured_turns=$1::jsonb,speaker_segments=$2::jsonb where call_id=$3",
      [JSON.stringify(legacyTurns), JSON.stringify(segments), callId(1)],
    );
    await db.query(
      "update coaching_canonical_runs set source_snapshot=jsonb_set(source_snapshot,'{structured_turns}',$1::jsonb) where id=$2",
      [JSON.stringify(legacyTurns), runId(1)],
    );
    expect(await signal()).toBeNull();
    await db.query(
      "update coaching_canonical_runs set source_snapshot=jsonb_set(source_snapshot,'{speaker_segments}',$1::jsonb) where id=$2",
      [JSON.stringify(segments), runId(1)],
    );
    expect(await signal()).toEqual(expected);
    await db.query(
      "update call_transcripts set speaker_segments=jsonb_set(speaker_segments,'{0,speaker}','\"customer\"') where call_id=$1",
      [callId(1)],
    );
    expect(await signal()).toBeNull();
    const replay = await report();
    expect(replay?.trainingSelectedSkill).toBeNull();
    expect(replay?.rows[0]).toMatchObject({
      trainingTotal: 23,
      state: "insufficient_training",
    });
  },
);

it("ignores a future status change and does not recover a win from a reopened deal", async () => {
  await db.query(
    `insert into coaching_sales_facts(organization_id,lead_id,provider,external_id,changed_at,recorded_at,status)
    values($1,$2,'salesforce','deal-1','2026-03-02','2026-03-02','open')`,
    [org, leadId(1)],
  );
  expect(await signal()).toEqual(expected);
  await db.query(
    `update coaching_sales_facts set changed_at='2026-02-01',recorded_at='2026-02-01'
    where lead_id=$1 and status='open'`,
    [leadId(1)],
  );
  expect(await signal()).toBeNull();
});

it("requires a verified HighLevel inventory snapshot and matching buyer", async () => {
  await db.query("update leads set external_source='gohighlevel' where id=$1", [leadId(1)]);
  await db.query("update coaching_sales_links set provider='gohighlevel' where lead_id=$1", [
    leadId(1),
  ]);
  await db.query(
    "update coaching_sales_facts set provider='gohighlevel',inventory_present=true,inventory_location='location',provider_buyer='contact',inventory_checked_at='2026-01-21' where lead_id=$1",
    [leadId(1)],
  );
  expect(await signal()).toBeNull();
  await db.query(
    "update contacts set external_source='gohighlevel',external_id='contact' where id=$1",
    [buyerId(1)],
  );
  expect(await signal()).toEqual(expected);
  await db.query(
    "update coaching_sales_facts set inventory_checked_at='2026-02-20' where lead_id=$1",
    [leadId(1)],
  );
  expect(await signal()).toBeNull();
});

it("keeps the current or disabled profile from inheriting old outcomes", async () => {
  await db.query(
    `insert into sales_context_versions(organization_id,version,context,created_by,created_at)
    values($1,2,$2,$3,'2026-02-10')`,
    [org, { ...context, enabled: false }, actor],
  );
  expect(await signal()).toBeNull();
  expect(await signal(org, rep, target, 2)).toBeNull();
  const oldReport = await report();
  expect(oldReport?.rows[0]).toMatchObject({
    trainingTotal: 24,
    holdoutTotal: 0,
    state: "no_holdout",
  });
});

it("scores a later holdout without learning from it or repeating a training buyer", async () => {
  const firstReport = await report();
  expect(firstReport?.trainingSelectedSkill).toBe("discovery");
  const first = firstReport?.rows[0];
  expect(first).toMatchObject({
    skill: "discovery",
    trainingTotal: 24,
    holdoutTotal: 2,
    holdoutScored: 2,
    holdoutWins: 1,
    behaviorBrier: 0.081633,
    pooledBrier: 0.25,
    state: "scored",
  });
  expect((await report("2026-02-23T12:00:00Z"))?.rows[0]).toMatchObject({
    trainingTotal: 24,
    holdoutTotal: 0,
    behaviorBrier: null,
    state: "no_holdout",
  });
  await db.query("update coaching_sales_facts set status='lost' where lead_id=$1", [leadId(25)]);
  expect(await signal()).toEqual(expected);
  expect((await report())?.rows[0]).toMatchObject({
    trainingTotal: 24,
    holdoutScored: 2,
    holdoutWins: 0,
    behaviorBrier: 0.295918,
  });
  await db.exec("savepoint invalid_window");
  await expect(report("infinity")).rejects.toMatchObject({ code: "22023" });
  await db.exec("rollback to savepoint invalid_window");
});

it("validates the Edge adapter and fails closed on malformed or unavailable results", async () => {
  const rpc = vi
    .fn()
    .mockResolvedValue({ data: { ...expected, source: "suppressed" }, error: null });
  const admin = { rpc } as unknown as Parameters<typeof loadOutcomeSignal>[0];
  expect(await loadOutcomeSignal(admin, org, rep, target, 1)).toEqual(expected);
  expect(rpc).toHaveBeenCalledWith("coaching_outcome_signal", {
    p_org: org,
    p_rep: rep,
    p_call: target,
    p_version: 1,
  });
  rpc.mockResolvedValue({ data: { ...expected, comparisonWins: 13 }, error: null });
  expect(await loadOutcomeSignal(admin, org, rep, target, 1)).toBeNull();
  rpc.mockRejectedValue(new Error("offline"));
  expect(await loadOutcomeSignal(admin, org, rep, target, 1)).toBeNull();
});
