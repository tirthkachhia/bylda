// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any -- inspect JSON returned by Postgres RPCs */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  handoffDatabase,
  id,
  org,
  manager,
  agent,
  peer,
  outsider,
  rep,
  peerRep,
} from "./handoff-database";
import { validateStructuredTranscript } from "../../../supabase/functions/_shared/coaching/transcript-parse";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import {
  normalizeCanonical,
  reviewCanonical,
} from "../../../supabase/functions/_shared/coaching/canonical-behaviors";
import { objectionWindow } from "../../../supabase/functions/_shared/coaching/objection-window";
import { parseOutcomeCsv } from "../coaching/outcomes";

let db: PGlite;
const objective = id(777);
const sql = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
beforeAll(async () => {
  db = await handoffDatabase();
  await db.exec(`alter table calls add column duration integer;
 alter table call_transcripts add column structured_turns jsonb,add column structured_meta jsonb,add column speaker_segments jsonb,add column created_at timestamptz default now();
 insert into auth.mfa_factors values('${agent}','verified');`);
  for (const name of [
    "20261103000007_outcome_import",
    "20261203000001_canonical_behaviors",
    "20261203000002_canonical_source_reads",
    "20261203000003_canonical_source_invalidation",
    "20261205000001_canonical_explorer",
    "20261215000001_coaching_evidence",
    "20261215000002_verified_call_state",
    "20261222000001_objection_coaching",
  ])
    await db.exec(sql(name));
}, 30000);
afterAll(async () => {
  await db?.close();
});
async function asUser(user: string, aal = "aal2") {
  await db.exec("reset role");
  await db.query(
    "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.aal',$2,false)",
    [user, aal],
  );
  await db.exec("set role authenticated");
}
const rpc = async (expr: string, ...args: unknown[]) =>
  (await db.query<{ v: any }>("select " + expr + " v", args)).rows[0].v;
const report = (who: string | null = rep) =>
  rpc("coaching_objection_report($1,now()-interval '30 days',now(),$2)", org, who);
const progress = () => rpc("coaching_objection_progress($1,$2)", org, objective);
const save = (version: number, input: object, key: number) =>
  rpc("save_coaching_objective($1,$2,$3,$4,$5)", org, objective, version, input, id(key));
async function publish(n: number, starts: string[], who = rep, after = false, withheld = 0) {
  await db.exec("reset role");
  const parsed = validateStructuredTranscript({
    turns: starts.flatMap((entry, i) => {
      const time = (s: number) => `${i}:${s.toFixed(3).padStart(6, "0")}`;
      const start = entry === "clear" ? (after ? 3.5 : 2.4) : 0.4;
      return [
        {
          speaker: "customer",
          text: "This is expensive.",
          start: time(0),
          end: time(2),
          overlap: start < 2,
        },
        {
          speaker: "rep",
          text: "We have a discount.",
          start: time(start),
          end: time(start + (after ? 2 : 3)),
          overlap: start < 2,
          rep_entry: entry,
        },
      ];
    }),
  });
  if (!parsed.ok) throw Error(parsed.reason);
  const turns = parsed.transcript.turns,
    source = sourceTurns(turns, ""),
    owned = source.map((t) => t.turn_id);
  const raw = starts.map((_, i) => ({
    key: "clarification",
    topic: "price",
    anchor: 2 * i,
    eligible: true,
    observed: false,
    stage: "decision",
    opportunity: "Price concern",
    explanation: "Answered without clarifying.",
    confidence: "high",
    context_turn_ids: [2 * i],
    buyer_turn_ids: [2 * i],
    rep_turn_ids: [2 * i + 1],
  }));
  const { observations } = normalizeCanonical(
    { complete: true, covered_turn_ids: owned, opportunities: raw },
    source,
    owned,
  );
  const verified = reviewCanonical(
    observations,
    {
      reviews: raw.map(({ anchor }) => ({
        claim_id: "clarification:" + anchor,
        verdict: "supported",
        quotes: source
          .slice(anchor, anchor + 2)
          .map((t) => ({ turn_id: t.turn_id, quote: t.text })),
      })),
    },
    source,
  );
  const snapshot = {
    transcript_text: source.map((t) => t.text).join("\n"),
    structured_turns: turns,
    structured_meta: null,
    resolved_turns: source,
    objection_version: 1,
    speaker_segments: null,
  };
  await db.query(
    `insert into calls(id,organization_id,rep_id,started_at,disposition) values($1,$2,$3,${after ? "clock_timestamp()" : "now()-interval '1 day' "},'booked')`,
    [id(n), org, who],
  );
  await db.query(
    "insert into call_transcripts(id,organization_id,call_id,transcript_text,structured_turns) values($1,$2,$3,$4,$5::jsonb)",
    [id(n + 100), org, id(n), snapshot.transcript_text, JSON.stringify(turns)],
  );
  const lease = await rpc("claim_coaching_canonical($1,$2,$3,1)", id(n), id(n + 100), snapshot);
  const result = await rpc(
    "complete_coaching_canonical_chunk($1,$2,0,$3)",
    lease.jobId,
    lease.token,
    {
      version: "canonical-v1",
      complete: true,
      covered_turn_ids: owned,
      withheld,
      models: ["fixture"],
      observations: verified.map((e) => ({ ...e, objection: objectionWindow(e, source, turns) })),
    },
  );
  expect(result.state).toBe("completed");
}
it("publishes reviewed calls, compares recorded bookings, assigns a pause and measures a separate observation window", async () => {
  await publish(1000, ["clear", "interruption"]);
  await publish(1001, ["clear"]);
  await publish(1002, ["unknown"]);
  await publish(1003, ["clear"]);
  await publish(1004, ["clear"], peerRep);
  await publish(1005, ["clear"], rep, false, 1);
  await publish(1006, ["clear"]);
  await asUser(manager);
  const when = new Date(Date.now() - 3600000).toISOString();
  const rows = parseOutcomeCsv(
    "call_id,outcome,occurred_at,source_reference\n" +
      [
        [1000, "next_step_not_booked"],
        [1001, "next_step_booked"],
        [1002, "next_step_booked"],
        [1003, "approved"],
        [1006, "next_step_booked"],
        [1006, "next_step_not_booked"],
      ]
        .map(([n, result]) => [id(Number(n)), result, when, "calendar"].join(","))
        .join("\n"),
  );
  const record = (input: unknown[]) =>
    rpc("import_coaching_outcomes($1,$2::jsonb)", org, JSON.stringify(input));
  await expect(record([{ ...rows[0], call_id: id(1004) }])).rejects.toThrow("outside your team");
  await expect(report(peerRep)).rejects.toThrow("scope");
  expect(await record(rows)).toBe(6);
  expect(await record(rows)).toBe(0);
  const sample = await report(null);
  expect(sample).toMatchObject({
    calls: 6,
    objections: 7,
    medianPauseSeconds: 0.4,
    medianTalkSharePct: 60,
    talkShareCalls: 5,
  });
  expect(sample.cohorts).toEqual([
    { interrupted: true, calls: 1, known: 1, booked: 0, unknown: 0, booked_pct: 0 },
    { interrupted: false, calls: 3, known: 1, booked: 1, unknown: 2, booked_pct: 100 },
    { interrupted: null, calls: 2, known: 1, booked: 1, unknown: 1, booked_pct: 100 },
  ]);
  expect(sample.patterns[0]).toMatchObject({
    topic: "price",
    missed_clarifications: 7,
    calls: 6,
    interruptions: 1,
    sample_adequate: false,
  });
  const definition = await rpc(
    "(select id from coaching_behavior_definitions where organization_id=$1 and behavior_key='clarification' and source_family='canonical')",
    org,
  );
  const input = {
    definitionId: definition,
    participantIds: [rep],
    reviewed: true,
    status: "assigned",
    title: "Pause after the buyer finishes",
    pauseTargetSeconds: 1.5,
    targetEligible: 5,
    observationEnd: new Date(Date.now() + 86400000).toISOString(),
  };
  await expect(save(0, { ...input, pauseTargetSeconds: -1 }, 778)).rejects.toThrow();
  const assigned = await save(0, input, 779);
  expect(assigned).toMatchObject({
    pauseTargetSeconds: 1.5,
    baseline: { objections: { medianPauseSeconds: 0.4 } },
    status: "assigned",
  });
  expect(await save(0, input, 779)).toEqual(assigned);
  const acknowledge = () =>
    rpc("acknowledge_coaching_objective($1,$2,1,$3)", org, objective, id(781));
  await expect(acknowledge()).rejects.toThrow("assigned participant");
  for (const actor of [peer, outsider]) {
    await asUser(actor);
    await expect(progress()).rejects.toThrow("unavailable");
    await expect(report()).rejects.toThrow();
  }
  await asUser(agent, "aal1");
  await expect(progress()).rejects.toThrow();
  await asUser(agent);
  await expect(record(rows)).rejects.toThrow("manager");
  await expect(save(1, { status: "observing" }, 780)).rejects.toThrow("manager");
  expect((await progress()).after).toBeNull();
  expect(await acknowledge()).toMatchObject({ status: "accepted", acknowledged: true });
  await asUser(manager);
  await save(2, { status: "observing" }, 782);
  await publish(1020, ["unknown", "unknown", "unknown", "unknown", "unknown"], rep, true);
  await asUser(manager);
  await expect(save(3, { status: "review" }, 783)).rejects.toThrow("measured pauses");
  await db.exec("reset role");
  await db.query("update calls set excluded_from_metrics=true where id=$1", [id(1020)]);
  for (let i = 0; i < 5; i++) await publish(1010 + i, ["clear"], rep, true);
  await asUser(manager);
  await save(3, { status: "review" }, 783);
  await save(4, { status: "completed" }, 784);
  await asUser(agent);
  const measured = await progress();
  expect(measured).toMatchObject({
    status: "completed",
    targetSeconds: 1.5,
    baselineChanged: false,
    before: { calls: 6, medianTalkSharePct: 60, medianPauseSeconds: 0.4 },
    after: {
      calls: 5,
      medianTalkSharePct: 50,
      pauses: 5,
      medianPauseSeconds: 1.5,
      knownBookings: 0,
    },
  });
  expect(measured.acknowledgedAt).toBeTruthy();
  expect(measured.after.cohorts[1].booked_pct).toBeNull();
  await db.exec("reset role");
  await db.query("update call_transcripts set structured_meta=$1 where call_id=$2", [
    { audio_quality: "poor" },
    id(1001),
  ]);
  await asUser(agent);
  expect(await progress()).toMatchObject({ baselineChanged: true, before: null });
  const eventId = measured.after.points[0].event_ids[0];
  await rpc("review_coaching_canonical($1,$2,'Wrong speaker on this turn')", org, eventId);
  expect((await progress()).after.calls).toBe(4);
  await db.exec("reset role");
  expect(await rpc("(select coaching_review_state(c) from calls c where id=$1)", id(1001))).toBe(
    "failed",
  );
  await db.query("update reps set excluded_from_metrics=true where id=$1", [rep]);
  await asUser(manager);
  await expect(progress()).rejects.toThrow("unavailable");
  expect(await rpc("list_coaching_objectives($1)", org)).toEqual([]);
}, 30000);
