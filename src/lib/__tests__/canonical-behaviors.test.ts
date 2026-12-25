import { expect, it } from "vitest";
import {
  canonicalChunks,
  normalizeCanonical,
  reviewCanonical,
} from "../../../supabase/functions/_shared/coaching/canonical-behaviors";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
const source: Evidence[] = [
  { turn_id: 0, speaker: "customer", text: "I am worried about the price.", start_s: 0, end_s: 3 },
  {
    turn_id: 1,
    speaker: "rep",
    text: "Is it the monthly cost or the total commitment?",
    start_s: 4,
    end_s: 7,
  },
  { turn_id: 2, speaker: "customer", text: "The monthly cost.", start_s: 8, end_s: 10 },
];
const candidate = {
  key: "clarification",
  anchor: 0,
  eligible: true,
  observed: true,
  stage: "decision",
  opportunity: "Buyer price concern",
  explanation: "Rep clarifies which cost matters",
  confidence: "high",
  context_turn_ids: [0],
  rep_turn_ids: [1],
  buyer_turn_ids: [0, 2],
};
const raw = (opportunities: unknown[] = [candidate]) => ({
  complete: true,
  covered_turn_ids: [0, 1, 2],
  opportunities,
});
const review = {
  reviews: [
    {
      claim_id: "clarification:0",
      verdict: "supported",
      quotes: [
        { turn_id: 0, quote: "worried about the price" },
        { turn_id: 1, quote: "monthly cost or the total commitment" },
      ],
    },
  ],
};
it("requires exact chunk bounds and inspected count for compact coverage acknowledgements", () => {
  const compact = {
    complete: true,
    first_owned_turn_id: 0,
    last_owned_turn_id: 2,
    inspected_turn_count: 3,
    opportunities: [candidate],
  };
  expect(normalizeCanonical(compact, source, [0, 1, 2]).observations).toHaveLength(1);
  for (const patch of [
    { first_owned_turn_id: 1 },
    { last_owned_turn_id: 1 },
    { inspected_turn_count: 2 },
    { complete: false },
  ])
    expect(() => normalizeCanonical({ ...compact, ...patch }, source, [0, 1, 2])).toThrow(
      "complete source chunk",
    );
});
it("retains exact source turns for independently reviewed occurrences and explicit non-occurrences", () => {
  const positive = normalizeCanonical(raw(), source, [0, 1, 2]);
  expect(positive.observations[0].rep).toEqual([source[1]]);
  expect(reviewCanonical(positive.observations, review, source)).toHaveLength(1);
  expect(
    normalizeCanonical(raw([{ ...candidate, observed: false }]), source, [0, 1, 2]).observations[0]
      .observed,
  ).toBe(false);
});
it("excludes unknown eligibility and unknown occurrence instead of treating missing information as zero", () => {
  expect(
    normalizeCanonical(
      raw([
        { ...candidate, eligible: null },
        { ...candidate, key: "listening", observed: null },
      ]),
      source,
      [0, 1, 2],
    ).observations,
  ).toHaveLength(0);
});
it("rejects invented sources, wrong actors, duplicate opportunities and low-confidence readings", () => {
  for (const row of [
    { ...candidate, rep_turn_ids: [99] },
    { ...candidate, rep_turn_ids: [0] },
    { ...candidate, buyer_turn_ids: [1] },
    { ...candidate, confidence: "low" },
  ])
    expect(normalizeCanonical(raw([row]), source, [0, 1, 2]).observations).toHaveLength(0);
  expect(
    normalizeCanonical(raw([candidate, { ...candidate, observed: false }]), source, [0, 1, 2])
      .observations,
  ).toHaveLength(0);
});
it("withholds claims when review evidence is missing, duplicated, contradicted or quoted incorrectly", () => {
  const observations = normalizeCanonical(raw(), source, [0, 1, 2]).observations;
  for (const reviews of [
    [],
    [review.reviews[0], review.reviews[0]],
    [{ ...review.reviews[0], verdict: "contradicted" }],
    [{ ...review.reviews[0], quotes: [{ turn_id: 0, quote: "invented quote" }] }],
  ])
    expect(reviewCanonical(observations, { reviews }, source)).toHaveLength(0);
  expect(() => reviewCanonical(observations, null, source)).toThrow("incomplete");
});
it("does not publish an incomplete source pass, and chunk ownership covers every turn exactly once", () => {
  expect(() =>
    normalizeCanonical({ ...raw(), covered_turn_ids: [0, 1] }, source, [0, 1, 2]),
  ).toThrow("complete source chunk");
  const chunks = canonicalChunks(source, 140);
  expect(chunks.flatMap((chunk) => chunk.owned)).toEqual([0, 1, 2]);
  expect(new Set(chunks.flatMap((chunk) => chunk.owned)).size).toBe(3);
  expect(
    normalizeCanonical({ ...raw(), covered_turn_ids: [1] }, source, [1]).observations,
  ).toHaveLength(0);
});

it("checks buyer sequence, generic replies, refusals and reversals beyond the extraction chunk", () => {
  const check = (text: string, tail: string, skipBuyer = false) => {
    const sample = [
      { ...source[0], text: "Can we see a demo?" },
      { ...source[1], text: "Can I show you Thursday at 2?" },
      { ...source[2], text },
    ];
    const rows = normalizeCanonical(
      raw([{ ...candidate, key: "next-step" }]),
      sample,
      [0, 1, 2],
    ).observations;
    const quotes = sample
      .filter((_, i) => !skipBuyer || i !== 2)
      .map((t) => ({ turn_id: t.turn_id, quote: t.text }));
    return reviewCanonical(
      rows,
      { reviews: [{ claim_id: "next-step:0", verdict: "supported", quotes }] },
      [...sample, { ...source[2], turn_id: 400, text: tail }],
    );
  };
  expect(check("Yes, send me the invite.", "Thank you.")).toHaveLength(1);
  expect(check("Thursday works.", "Thanks.")).toHaveLength(1);
  expect(check("Yes, if my manager agrees.", "Thanks.")).toHaveLength(0);
  expect(check("What about the installation fee?", "Thanks.")).toHaveLength(0);
  expect(check("No, Thursday is full.", "Thanks.")).toHaveLength(0);
  for (const answer of [
    "Yes.",
    "Yes, I heard you.",
    "Friday works.",
    "Thursday at 4 pm works.",
    "Thursday works at 2:30.",
    "Thursday works pending approval.",
    "Thursday works assuming I get approval.",
    "Thursday works?",
  ]) {
    expect(check(answer, "Thanks."), answer).toHaveLength(0);
  }
  expect(check("Thursday works.", "Actually, I can’t make it.")).toHaveLength(0);
  expect(check("Thursday works.", "I need to reschedule.")).toHaveLength(0);
  expect(check("Okay.", "Thank you.")).toHaveLength(0);
  expect(check("Maybe next week.", "Thanks")).toHaveLength(0);
  expect(check("Please stop calling me.", "Thanks")).toHaveLength(0);
  expect(check("Thursday works.", "Actually, cancel the demo.")).toHaveLength(0);
  expect(check("Thursday works.", "Great", true)).toHaveLength(0);
});
