import { expect, it, vi } from "vitest";
import {
  fileOnlyBranch,
  practiceAllowed,
  knownBuyerTurns,
  decisionExchange,
  maskedTiming,
  reversedCallback,
  progressiveCoach,
  cleanHandoff,
} from "../../../supabase/functions/_shared/coaching/progressive-coach";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALResult } from "../../../supabase/functions/_shared/pal/types";
const source: Evidence[] = [
  "What is your current setup?",
  "We file hours twice. Can this change?",
  "What needs to transfer?",
  "I'll check on Tuesday.",
  "That works.",
].map((text, turn_id) => ({
  text,
  turn_id,
  speaker: turn_id === 1 || turn_id === 4 ? "customer" : "rep",
  start_s: null,
  end_s: null,
}));
const card = {
  cueId: 1,
  responseId: 2,
  need: "Avoid duplicate hours entry.",
  coaching: "You asked what needs to transfer.",
  next: "The rep offered a Tuesday check.",
  scenario: "Can we stop entering hours twice?",
  question: "Which entries need to transfer?",
  when: "If they say overtime",
  follow: "Which pay code receives overtime?",
  evidence: [0],
  actionEvidence: [3, 4],
  verified: [],
};
function run(overrides: Record<string, unknown> = {}) {
  const ask = vi.fn(
    async () => ({ model: "test", toolResult: { ...card, ...overrides } }) as unknown as PALResult,
  );
  return {
    ask,
    result: progressiveCoach(
      source,
      "Timekeeping",
      ask,
      { anchors: [1, 2], final: [3, 4] },
      "requestType" in overrides || "knownIds" in overrides ? "intent" : undefined,
    ),
  };
}
it("orders the substantive buyer exchange before supporting and closing evidence in one generation", async () => {
  const { ask, result } = run();
  const r = await result;
  expect(r.practice?.turn).toBe(1);
  expect(r.card.evidence).toEqual([1, 2, 0, 3, 4]);
  expect(r.finding.actionEvidence).toEqual([3, 4]);
  expect(ask).toHaveBeenCalledOnce();
});
it("does not anchor a rehearsal to the buyer's scheduling assent alone", async () => {
  const r = await run({ cueId: 0, responseId: 4 }).result;
  expect(r.practice).toBeNull();
  expect(r.card.question).toBe("");
  expect(r.finding.next).toEqual(card.next);
});
it("rejects swapped roles, invented IDs, earlier replies and screened excerpts", () => {
  expect(decisionExchange(source, 2, 1)).toEqual([]);
  expect(decisionExchange(source, 1, 0)).toEqual([1]);
  for (const v of [-1, 99, NaN, "1", null]) expect(decisionExchange(source, v, 2)).toEqual([]);
  expect(
    decisionExchange(
      source.map((t) => ({ ...t, text: "password" })),
      1,
      2,
    ),
  ).toEqual([]);
});
it("keeps masked dates and zones unknown, without restoring other bracketed claims or private data", async () => {
  const r = await run({
    need: "New service effective [name] 1.",
    next: "Call on the 23rd of [name] at 8:30 a.m. [redacted] time.",
  }).result;
  expect(r.card.need).toBe("New service effective on an unspecified date.");
  expect(r.card.next).toBe(
    "Call on the 23rd of an unspecified month at 8:30 a.m. (time zone unknown).",
  );
  expect(cleanHandoff(maskedTiming("Call at 8:30 [confirmed] time."))).toBe("");
  expect(maskedTiming("At 8:30 [redacted] time. Send to test@example.com")).toBe("");
  expect((await run({ question: "Is [name] ready?" }).result).practice).toBeNull();
});
it("blocks a reversed callback number request without suppressing delivery confirmation", () => {
  expect(
    reversedCallback("Please leave your callback number.", "What number should I leave?"),
  ).toBe(true);
  expect(
    reversedCallback("Please leave your callback number.", "Can you confirm you got it?"),
  ).toBe(false);
  expect(reversedCallback("I have three offices.", "Which number should I leave?")).toBe(false);
});
it("keeps supporting buyer facts distinct from rep assumptions, redactions and closing evidence", async () => {
  const turns = [
    ...source,
    { ...source[1], turn_id: 5, text: "[contact exchange]" },
    { ...source[1], turn_id: 6, text: "secret key" },
  ];
  expect(knownBuyerTurns(turns, [2, 1, 1, "4", 4, 5, 6, -1, 9])).toEqual([1, 4]);
  expect(knownBuyerTurns(turns, null)).toEqual([]);
  const r = await run({ requestType: "evaluate", knownIds: [4, 1, 900], actionEvidence: [3] })
    .result;
  expect(r.finding.actionEvidence).toEqual([3]);
  expect(r.card.evidence).toEqual([1, 2, 0, 4, 3]);
  expect(r.practice?.turn).toBe(1);
});
it("keeps service, delivery, coordination and evaluation actionable but never presses a refusal", async () => {
  for (const requestType of ["resolve", "deliver", "coordinate", "evaluate"]) {
    const r = await run({ requestType }).result;
    expect(r.practice?.turn).toBe(1);
    expect(r.requestType).toBe(requestType);
  }
  for (const requestType of ["message", "decline", "unclear", "other", true, {}]) {
    expect(practiceAllowed(requestType)).toBe(false);
    const r = await run({ requestType }).result;
    expect(r.practice).toBeNull();
    expect(r.finding.next).toBe(card.next);
  }
});
it("keeps an email-only rehearsal on delivery and moves the entire safe branch together", () => {
  const example = {
    ...card,
    question: "What would help in the email?",
    follow: "Which features should we discuss?",
  };
  const alternate = {
    when: "If they need a searchable message",
    follow: "Which subject line would make it easy to find?",
  };
  const cue = "Send the details to keep on file.";
  expect(fileOnlyBranch(cue, example, alternate)).toBeUndefined();
  expect(example.when).toBe(alternate.when);
  expect(example.follow).toBe(alternate.follow);
  const unsafe = { ...example, follow: "Would a demo help?" };
  fileOnlyBranch(cue, unsafe);
  expect(unsafe.question).toBe("");
  expect(unsafe.follow).toBe("");
  expect(fileOnlyBranch("We would like to evaluate the features.", { ...card }, alternate)).toEqual(
    alternate,
  );
});
