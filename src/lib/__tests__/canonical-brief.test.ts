import { expect, it } from "vitest";
import {
  buildCanonicalBrief,
  type BriefFinding,
} from "../../../supabase/functions/_shared/coaching/canonical-brief";
import { coachingFor, adequate, comparable, ranked } from "../bylda-v2/coaching";
import type { CanonicalObservation, CanonicalExplorerRow } from "../bylda-v2/canonical";
const rep = {
  text: "Here is the price.",
  turn_id: 2,
  start_s: 0,
  end_s: 3,
  speaker: "rep" as const,
};
const sample: BriefFinding = {
  id: "finding",
  run_id: "run",
  call_id: "call",
  anchor: 2,
  behavior_key: "clarification",
  observed: false,
  evidence: { rep: [rep], buyer: [], context: [] },
};
it("uses the weakest adequate rate, retains a real win and limits evidence to three separate calls", () => {
  const rows = Array.from({ length: 15 }, (_, i) => ({
    ...sample,
    id: String(i),
    call_id: String(i % 4),
  }));
  const brief = buildCanonicalBrief(
    [...rows, { ...sample, id: "win", observed: true, behavior_key: "discovery" }],
    "listening",
  )!;
  expect(brief.headline).toContain("0 of 15");
  expect(brief.strength?.cited[0].canonical_source?.event_id).toBe("win");
  expect(brief.patterns[0].cited).toHaveLength(3);
  expect(brief.patterns[0].cited[0].start_s).toBe(0);
  expect(brief.recheck).toContain("no recorded chances");
  expect(buildCanonicalBrief([])).toBeNull();
});
it("stops a pitch after a refusal in a finding and its brief", () => {
  const item = {
    ...sample,
    evidence: {
      ...sample.evidence,
      buyer: [{ ...rep, speaker: "customer" as const, text: "No thanks" }],
    },
  };
  expect(buildCanonicalBrief([item])!.drill.line_to_practice).toContain("end the pitch");
  expect(
    coachingFor({ ...item, behavior_key: "clarification" } as unknown as CanonicalObservation)
      .action,
  ).toContain("end the pitch");
});
it("ignores tiny, unknown and legacy inverse rates and requires adequacy in both periods", () => {
  const rows = [
    ["discovery", 49, 57],
    ["premature", 1, 34],
    ["clarification", 0, 29],
    ["listening", 0, 0],
    ["next-step", 0, 3],
  ].map(([behavior, observed, eligible]) => ({
    behavior,
    current: { observed, eligible, sampleAdequate: true, calls: 3 },
    previous: { observed, eligible: 14, sampleAdequate: true, calls: 5 },
    comparable: true,
  })) as CanonicalExplorerRow[];
  const list = ranked(rows);
  expect(list).toHaveLength(4);
  expect(list.find((row) => adequate(row.current))?.behavior).toBe("clarification");
  expect(list.some(comparable)).toBe(false);
});

it("links the actual opportunity to the response and compares a success on the same skill", () => {
  const miss = {
    ...sample,
    opportunity: "The buyer questioned the fee.",
    evidence: {
      ...sample.evidence,
      buyer: [{ ...rep, speaker: "customer" as const, turn_id: 1, text: "Why that fee?" }],
    },
  };
  const brief = buildCanonicalBrief([
    miss,
    { ...sample, id: "other", behavior_key: "listening", observed: true },
    { ...sample, id: "same", call_id: "second", observed: true },
  ])!;
  expect(brief.measures).toHaveLength(4);
  expect(brief.measures?.find((m) => m.key === "clarification")).toMatchObject({
    observed: 1,
    eligible: 2,
    calls: 2,
    adequate: false,
  });
  expect(brief.measures?.find((m) => m.key === "discovery")?.eligible).toBe(0);
  expect(brief.strength?.cited[0].canonical_source?.event_id).toBe("same");
  const p = brief.patterns[0];
  expect(p.what_happened).toContain("1 of 2 eligible exchanges across one call");
  expect(p.cited[0]).toMatchObject({
    situation: miss.opportunity,
    buyer_first: true,
    customer_text: "Why that fee?",
    rep_text: rep.text,
  });
  expect(p.why_it_matters).toContain("concern");
  expect(p.say_instead).toContain("Pause");
  expect(brief.drill.review_question).toContain("objection");
  expect(brief.drill.check).toContain("next 5 objections");
});
it("does not manufacture gaps when every opportunity is observed", () => {
  const brief = buildCanonicalBrief([{ ...sample, behavior_key: "next-step", observed: true }])!;
  expect(brief.patterns).toEqual([]);
  expect(brief.strength?.cited).toHaveLength(1);
  expect(brief.headline).toContain("1 of 1 opportunity");
  expect(brief.drill.check).toContain("proposed follow-ups");
});
it("retains a refusal even if it occurs after the third call", () => {
  const rows = Array.from({ length: 4 }, (_, i) => ({ ...sample, call_id: String(i) }));
  rows[3].evidence = {
    ...sample.evidence,
    context: [{ ...rep, speaker: "customer", text: "Don't contact me." }],
  };
  const brief = buildCanonicalBrief(rows)!;
  expect(brief.patterns[0].cited[0].call_id).toBe("3");
  expect(brief.patterns[0].what_happened).toContain("4 calls");
  expect(brief.drill.check).toContain("refusals");
  expect(brief.patterns[0].say_instead).toContain("close the conversation");
});

it("shows distinct positive examples across calls without creating a missed pattern", () => {
  const done = { ...sample, observed: true };
  const brief = buildCanonicalBrief([done, done, { ...done, call_id: "second" }])!;
  expect(brief.strength?.cited.map((c) => c.call_id)).toEqual(["call", "second"]);
  expect(brief.strength?.what_happened).toContain("Checking the concern");
  expect(brief.patterns).toEqual([]);
});

it("links the nearest buyer turns in order and keeps skill totals specific to each call", () => {
  const buyer = (turn_id: number, text: string) => ({
    ...rep,
    speaker: "customer" as const,
    turn_id,
    text,
  });
  const price = {
    ...sample,
    explanation: "A concern went unanswered.",
    opportunity: "The buyer asked about price.",
    evidence: {
      ...sample.evidence,
      buyer: [buyer(4, "I see."), buyer(0, "Hello"), buyer(1, "What about the cost?")],
    },
  };
  const brief = buildCanonicalBrief([
    price,
    { ...sample, id: "second", behavior_key: "listening", observed: true },
    { ...sample, call_id: "other", id: "third", observed: true },
  ])!;
  expect(brief.call_reviews?.map((c) => c.skills.length)).toEqual([2, 1]);
  const first = brief.call_reviews![0].skills[0];
  expect(first).toMatchObject({
    observed: 0,
    eligible: 1,
    example_observed: false,
    example: {
      customer_text: "What about the cost?",
      buyer_reply: "I see.",
      reason: price.explanation,
    },
  });
  expect(first.practice).toContain("cost");
  expect(brief.coverage_note).toContain("follow-up");
});
it("respects buyer refusal in the extra examples and keeps period totals beyond the example limit", () => {
  const items = Array.from({ length: 17 }, (_, i) => ({
    ...sample,
    id: String(i),
    call_id: String(i),
    evidence: {
      ...sample.evidence,
      buyer: [{ ...rep, speaker: "customer" as const, text: "Stop calling me." }],
    },
  }));
  const brief = buildCanonicalBrief(items)!;
  expect(brief.call_reviews).toHaveLength(12);
  expect(brief.measures?.find((m) => m.key === "clarification")?.eligible).toBe(17);
  expect(brief.call_reviews?.every((c) => c.skills[0].practice.includes("end the pitch"))).toBe(
    true,
  );
});
