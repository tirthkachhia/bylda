import { expect, it } from "vitest";
import { objectionWindow } from "../../../supabase/functions/_shared/coaching/objection-window";
import {
  normalizeCanonical,
  reviewCanonical,
} from "../../../supabase/functions/_shared/coaching/canonical-behaviors";
import { turnsFromSegments } from "../../../supabase/functions/_shared/coaching/segment-provenance";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import { parseTimestamp } from "../../../supabase/functions/_shared/coaching/transcript-parse";
import { coachingFor, findingTurn } from "../bylda-v2/coaching";
import type { CanonicalObservation } from "../bylda-v2/canonical";

const cue = { speaker: "buyer", text: "We cannot afford that.", start: 1122, end: 1124 };
const reply = {
  speaker: "agent",
  text: "We could discount it.",
  start: 1122.4,
  end: 1126,
  overlap: true,
};
const repeat = { ...cue, text: "It's still too expensive.", start: 1127, end: 1128 };
function fixture(segments: unknown[], repeated_at: number | null = null) {
  const parsed = turnsFromSegments(segments)!;
  const source = sourceTurns(parsed, "");
  const ids = source.map((t) => t.turn_id);
  const { observations } = normalizeCanonical(
    {
      complete: true,
      covered_turn_ids: ids,
      opportunities: [
        {
          key: "clarification",
          anchor: 0,
          topic: "price",
          eligible: true,
          observed: false,
          stage: "decision",
          confidence: "high",
          opportunity: "Budget",
          explanation: "Proposed a discount before asking.",
          context_turn_ids: [0],
          buyer_turn_ids: [0],
          rep_turn_ids: source.filter((t) => t.speaker === "rep").map((t) => t.turn_id),
          repeated_at,
        },
      ],
    },
    source,
    ids,
  );
  const event = observations[0];
  return { source, event, parsed, measure: () => objectionWindow(event, source, parsed) };
}
it("preserves subsecond and hour boundaries without decimal minutes or range overflow", () => {
  expect(parseTimestamp("1:02:03.125")).toBe(3723.125);
  expect(parseTimestamp("18:42.400")).toBe(1122.4);
  for (const value of ["18.4:42", "1:2.3:04", "18:60.0", "1".repeat(305) + ":02"])
    expect(parseTimestamp(value)).toBeNull();
});
it("keeps time from onset, signed gap, and silence distinct; overlap alone is inconclusive", () => {
  const { measure } = fixture([cue, reply]);
  expect(measure()).toMatchObject({
    onsetSeconds: 0.4,
    gapSeconds: -1.6,
    pauseSeconds: null,
    overlap: true,
    interrupted: null,
  });
  expect(
    fixture([cue, { ...reply, rep_entry: "non_interrupting_overlap" }]).measure().interrupted,
  ).toBe(false);
  expect(fixture([cue, { ...reply, rep_entry: "interruption" }]).measure().interrupted).toBe(true);
  expect(
    fixture([cue, { ...reply, rep_entry: "interruption", end: 1123 }]).measure().interrupted,
  ).toBeNull();
  expect(fixture([cue, { ...reply, start: 1124.4, overlap: false }]).measure()).toMatchObject({
    pauseSeconds: 0.4,
    onsetSeconds: 2.4,
    overlap: false,
    interrupted: false,
  });
});
it("does not borrow later speakers, fabricate missing times, or turn conflicting signals into zeros", () => {
  expect(turnsFromSegments([{ ...cue, role: "agent" }])![0].speaker).toBe("unknown");
  for (const segments of [
    [cue, { ...cue, speaker: "Alex" }, reply],
    [cue, { ...reply, start: 1121 }],
    [cue, { ...reply, end: null }],
    [cue, { ...reply, start: 1124.4 }],
    [cue, { ...reply, overlap: false, start: 1124 }],
  ]) {
    expect(fixture(segments).measure()).toMatchObject({ interrupted: null, pauseSeconds: null });
  }
  const { event, source, parsed } = fixture([cue, reply]);
  expect(objectionWindow(event, source, parsed, true).repSeconds).toBeNull();
  parsed[0].text = "Wrong source";
  expect(objectionWindow(event, source, parsed).buyerSeconds).toBeNull();
});
it("unions each participant's cited speech and excludes silence and later dialogue", () => {
  expect(
    fixture([
      cue,
      { ...cue, start: 1123.5, end: 1125 },
      { ...reply, overlap: false, start: 1125.4 },
      { ...reply, start: 1125.8, end: 1126.5 },
      repeat,
      { ...reply, start: 1130, end: 1200 },
    ]).measure(),
  ).toMatchObject({
    repSeconds: 1.1,
    buyerSeconds: 3,
    pauseSeconds: 0.4,
    responseTurn: 2,
    lastResponseTurn: 3,
  });
});
it("requires a later quoted buyer turn for recurrence and links the timeline to the initial buyer cue", () => {
  const { event, source, measure } = fixture([cue, reply, repeat], 2);
  const verify = (n: number) =>
    reviewCanonical(
      [event],
      {
        reviews: [
          {
            claim_id: "clarification:0",
            verdict: "supported",
            quotes: source.slice(0, n).map((t) => ({ turn_id: t.turn_id, quote: t.text })),
          },
        ],
      },
      source,
    );
  expect(verify(2)).toHaveLength(0);
  expect(verify(3)).toHaveLength(1);
  expect(fixture([cue, reply, repeat], 1).measure().repeatedAt).toBeNull();
  const item = {
    behavior_key: "clarification",
    anchor: 0,
    evidence: { buyer: event.buyer, rep: event.rep, context: event.context, objection: measure() },
  } as CanonicalObservation;
  expect(findingTurn(item)).toEqual(source[0]);
  expect(coachingFor(item).turns).toEqual(source);
  expect(coachingFor(item).timing).toContain("Overlapping speech");
});
