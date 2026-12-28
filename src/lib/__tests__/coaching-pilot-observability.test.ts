// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
const org = id(1);
const call = id(2);
const user = id(3);
const run = id(4);
const existingMigrations = [
  "20261227000001_coaching_operations.sql",
  "20261227000002_coaching_script_ratings.sql",
  "20261227000003_coaching_recorded_spend.sql",
  "20261227000004_audio_health.sql",
];
let db: PGlite;
type Column = { table_name: string; column_name: string; data_type: string };
let previousColumns: Column[];
let previousFeedback: string;

async function columns() {
  return (
    await db.query<Column>(`
      select table_name, column_name, data_type from information_schema.columns
      where table_schema = 'coaching_ops'
      order by table_name, ordinal_position
    `)
  ).rows;
}

async function feedbackDefinition() {
  return (
    await db.query<{ definition: string }>(
      "select pg_get_viewdef('coaching_ops.feedback'::regclass) definition",
    )
  ).rows[0].definition;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    create schema cron;
    create function cron.schedule(text, text, text) returns bigint language sql as 'select 1::bigint';
    create table public.reps(id uuid primary key, organization_id uuid, excluded_from_metrics boolean);
    create table public.calls(
      id uuid primary key, organization_id uuid, rep_id uuid, metadata jsonb,
      created_at timestamptz, excluded_from_metrics boolean
    );
    create table public.usage_events(
      organization_id uuid, resource_key text, created_at timestamptz,
      actual_cost_usd numeric, status text, metadata jsonb
    );
    create table public.coaching_canonical_runs(id uuid primary key, call_id uuid);
    create table public.coaching_canonical_jobs(
      call_id uuid, organization_id uuid, updated_at timestamptz, status text, results jsonb
    );
    create table public.call_score_summaries(call_id uuid, duration_seconds numeric, exchange_count integer);
    create table public.call_exchange_scores(call_id uuid);
    create table public.call_transcripts(call_id uuid, organization_id uuid, transcript_text text);
  `);
  for (const migration of existingMigrations) {
    await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
  }
  previousColumns = await columns();
  previousFeedback = await feedbackDefinition();
  await db.exec(
    readFileSync("supabase/migrations/20261228000121_coaching_pilot_observability.sql", "utf8"),
  );
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec("begin; update coaching_ops.config set starts = now() - interval '1 day'");
});

afterEach(async () => {
  await db.exec("rollback");
});

async function fixtureCall(
  callId: string,
  stage: string | null,
  source: string,
  ageMinutes: number,
  audioPath = "",
) {
  await db.query(
    `insert into public.calls values (
      $1, $2, null, jsonb_build_object(
        'coaching_stage', $3::text, 'transcription_status', $4::text, 'audio_path', $6::text,
        'coaching_updated_at', to_char(
          (now() - $5::int * interval '1 minute') at time zone 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
        )
      ), now() - $5::int * interval '1 minute', false
    )`,
    [callId, org, stage, source, ageMinutes, audioPath],
  );
}

async function inference(
  stage: string,
  usd: number | null,
  state = "ok",
  callId: string | null = call,
) {
  await db.query(
    `insert into public.coaching_inference_events
      (call_id, stage, model, pass, tier, estimated_usd, state)
      values ($1, $2, 'fixture', 'test', 'standard', $3, $4)`,
    [callId, stage, usd, state],
  );
}

async function completedAudio() {
  await fixtureCall(call, "analyzed", "transcribed", 10, "test-audio");
  await db.query(
    "insert into public.coaching_canonical_jobs values ($1, $2, now(), 'completed', $3::jsonb)",
    [
      call,
      org,
      JSON.stringify([
        {
          terra: {
            revision: "fixture",
            practice: { question: "Can we compare costs?", follow: "Which fee should we compare?" },
            finding: { actionEvidence: [0], evidence: [0] },
          },
        },
      ]),
    ],
  );
  await db.query("insert into public.call_score_summaries values ($1, 120, 2)", [call]);
  await db.query("insert into public.call_exchange_scores values ($1)", [call]);
  for (const [resource, cost] of [
    ["coaching-transcriber", 0.001],
    ["coaching-jev", 0.002],
  ] as const) {
    await db.query(
      `insert into public.usage_events values
        ($1, $2, now(), $3, 'succeeded', jsonb_build_object('call_id', $4::text))`,
      [org, resource, cost, call],
    );
  }
  await inference("native", 0.002);
  await inference("canonical", 0.003);
}

async function audioHealth() {
  return (
    await db.query(
      `select receipt_state, model_usd::float8, remaining_for_infrastructure_usd::float8, unknown_receipts::int
        from coaching_ops.audio_health where call_id = $1`,
      [call],
    )
  ).rows[0];
}

async function issueReasons(callId = call) {
  return (
    await db.query<{ reason: string }>(
      "select reason from coaching_ops.issues where call_id = $1",
      [callId],
    )
  ).rows.map(({ reason }) => reason);
}

it("keeps existing view columns and the feedback definition", async () => {
  const currentColumns = await columns();
  expect(
    currentColumns.filter(({ column_name }) => column_name !== "processing_unknown_receipts"),
  ).toEqual(previousColumns);
  expect(await feedbackDefinition()).toBe(previousFeedback);
});

it.each(["ask", "practice", "playbook"])(
  "keeps unknown %s receipts out of audio completeness and tracks their failures separately",
  async (optionalStage) => {
    await completedAudio();
    await inference(optionalStage, null, "timeout");
    await inference(optionalStage, 0.012);

    expect(await audioHealth()).toEqual({
      receipt_state: "complete",
      model_usd: 0.008,
      remaining_for_infrastructure_usd: 0.002,
      unknown_receipts: 1,
    });
    const spend = await db.query(
      `
      select processing_usd::float8, optional_usd::float8, total_recorded_usd::float8,
        unknown_receipts::int, processing_unknown_receipts::int, optional_failures::int
      from coaching_ops.recorded_spend where call_id = $1
    `,
      [call],
    );
    expect(spend.rows).toEqual([
      {
        processing_usd: 0.008,
        optional_usd: 0.012,
        total_recorded_usd: 0.02,
        unknown_receipts: 1,
        processing_unknown_receipts: 0,
        optional_failures: 1,
      },
    ]);
    expect(await issueReasons()).toEqual(
      expect.arrayContaining([
        "optional_failure",
        "optional_missing_receipt",
        "optional_over_cent",
      ]),
    );
    expect(await issueReasons()).not.toContain("audio_missing_cost");
    expect(await issueReasons()).not.toContain("processing_over_cent");
  },
);

it("still withholds model totals when processing has an unknown receipt", async () => {
  await completedAudio();
  await inference("native", null);
  await inference("practice", null, "timeout");

  expect(await audioHealth()).toMatchObject({ receipt_state: "missing_cost", model_usd: null });
  expect(await issueReasons()).toEqual(
    expect.arrayContaining(["audio_missing_cost", "missing_receipt", "optional_failure"]),
  );
});

it("keeps capacity rejections and workspace-level optional receipts out of per-call costs", async () => {
  await completedAudio();
  await inference("ask", null, "capacity");
  await inference("playbook", 0.03, "ok", null);

  expect(await audioHealth()).toMatchObject({
    receipt_state: "complete",
    model_usd: 0.008,
    unknown_receipts: 0,
  });
  expect(await issueReasons()).not.toContain("optional_missing_receipt");
  expect(await issueReasons()).not.toContain("optional_failure");
  expect(await issueReasons()).not.toContain("optional_over_cent");
});

it("opens the existing stalled alert only for stale supplied transcripts in transcribed", async () => {
  const fresh = id(5);
  const audio = id(6);
  const recent = id(7);
  await fixtureCall(call, "transcribed", "supplied", 21);
  await fixtureCall(fresh, "transcribed", "supplied", 5);
  await fixtureCall(audio, "transcribed", "transcribed", 21, "test-audio");
  await fixtureCall(recent, "transcribed", "supplied", 19);

  await db.exec("select coaching_ops.check_health()");
  const active = await db.query(
    "select call_id, reason from coaching_ops.alerts where resolved_at is null and reason = 'stalled'",
  );
  expect(active.rows).toEqual([{ call_id: call, reason: "stalled" }]);
  expect(await audioHealth()).toBeUndefined();
});

it("continues to surface existing script feedback and audio configuration alerts", async () => {
  await fixtureCall(call, "failed", "queued", 15, "test-audio");
  await db.query(
    `update public.calls set metadata = metadata || '{"coaching_error":"Invalid transcription credentials"}' where id = $1`,
    [call],
  );
  await db.query("insert into auth.users values ($1)", [user]);
  await db.query("insert into public.coaching_canonical_runs values ($1, $2)", [run, call]);
  await db.query(
    "insert into public.coaching_script_ratings(run_id, user_id, useful) values ($1, $2, false)",
    [run, user],
  );

  expect(await audioHealth()).toMatchObject({ receipt_state: "configuration", model_usd: null });
  expect(await issueReasons()).toEqual(
    expect.arrayContaining(["failed_job", "audio_configuration", "script_not_useful"]),
  );
});

it("detects when a saved TXT import never reached the analysis queue", async () => {
  const fresh = id(5);
  const missing = id(6);
  await fixtureCall(call, null, "supplied", 21);
  await fixtureCall(fresh, null, "supplied", 5);
  await fixtureCall(missing, null, "supplied", 21);
  await db.query(
    "insert into public.call_transcripts values ($1, $3, 'Rep: A saved fixture'), ($2, $3, 'Buyer: A newer fixture')",
    [call, fresh, org],
  );
  await db.exec("select coaching_ops.check_health()");
  expect(
    (
      await db.query(
        "select call_id from coaching_ops.alerts where resolved_at is null and reason = 'stalled'",
      )
    ).rows,
  ).toEqual([{ call_id: call }]);
  expect(await audioHealth()).toBeUndefined();
});
