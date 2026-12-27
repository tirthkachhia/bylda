import { expect, it } from "vitest";
import { progressiveCoach } from "../../../supabase/functions/_shared/coaching/progressive-coach";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALResult } from "../../../supabase/functions/_shared/pal/types";

const known = "Our director decides whether to renew. I need to explain the options to her.";
const repeat = "What decision does your director need to make?";
const next = "Which cost would make the renewal comparison useful to her?";
const alternate = {
  when: "If they want a breakdown of support",
  follow: "Which support hours should the summary cover?",
};

async function review(
  overrides: Record<string, unknown> = {},
  fact = known,
  role: Evidence["speaker"] = "customer",
) {
  const source: Evidence[] = [
    "How can I help?",
    fact,
    "Can you explain the two plans?",
    "The plans cover different hours.",
    "Thanks.",
  ].map((text, turn_id) => ({
    text,
    turn_id,
    speaker: turn_id === 1 ? role : [2, 4].includes(turn_id) ? "customer" : "rep",
    start_s: null,
    end_s: null,
  }));
  const raw = {
    cueId: 2,
    responseId: 3,
    knownIds: [1],
    contextIds: [],
    ambiguousIds: [],
    requestType: "evaluate",
    evidence: [2, 3],
    actionEvidence: [],
    verified: [],
    need: "The caller needs an explanation of two plans.",
    coaching: "You mentioned hours but left out the difference.",
    next: "No next action could be verified.",
    scenario: "I need to explain the options.",
    question: "Which part is hard to explain?",
    when: "If they need to compare costs",
    follow: repeat,
    alternate,
    ...overrides,
  };
  const ask = async () => ({ toolResult: raw, model: "test" }) as unknown as PALResult;
  return progressiveCoach(
    source,
    "Support plans",
    ask,
    { anchors: [1, 2, 3], final: [4] },
    "intent",
  );
}

it("moves an intact alternate up when a follow-up asks for a decision already stated", async () => {
  const { practice, finding } = await review();
  expect(practice).toMatchObject(alternate);
  expect(practice?.alternate).toBeUndefined();
  expect(finding.actionEvidence).toEqual([]);
});
it("drops a redundant alternate without changing the specific primary question", async () => {
  const { practice } = await review({
    follow: next,
    alternate: { ...alternate, follow: "Who makes the final decision?" },
  });
  expect(practice?.follow).toBe(next);
  expect(practice?.alternate).toBeUndefined();
});
it("withholds an already answered opening question but keeps the coaching finding", async () => {
  const { practice, finding } = await review({
    question: "Who decides whether to renew?",
    follow: next,
  });
  expect(practice).toBeNull();
  expect(finding.coaching).toContain("hours");
});
it("allows a question about an open criterion instead of repeating the decision", async () => {
  const { practice } = await review({
    follow: "What information does the director need to make the decision?",
  });
  expect(practice?.follow).toContain("information");
  expect(practice?.alternate).toEqual(alternate);
});
it("does not treat uncertain, rep-only or disputed facts as buyer answers", async () => {
  for (const result of [
    await review({}, "I am not sure who decides."),
    await review({}, known, "rep"),
    await review({ ambiguousIds: [1] }),
  ])
    expect(result.practice?.follow).toBe(repeat);
});
it("never substitutes a different question for an already answered one without an eligible alternate", async () => {
  const result = await review({ alternate: { when: "If they need help", follow: "Who decides?" } });
  expect(result.practice).toBeNull();
  expect(result.card.question).toBe("");
  expect(result.card.when).toBe("");
  expect(result.card.follow).toBe("");
  expect(result.finding.evidence).toContain(1);
});
it("keeps questions about other decisions, authority and people available", async () => {
  for (const follow of [
    "Who decides whether to switch?",
    "What decision does the owner need to make?",
    "Who else needs to review the renewal?",
  ]) {
    expect((await review({ follow })).practice?.follow).toEqual(follow);
  }
});
it("does not infer decision authority from someone receiving a summary", async () => {
  const result = await review(
    { follow: "Who makes the final decision?" },
    "Our director wants a summary for the renewal.",
  );
  expect(result.practice?.follow).toBe("Who makes the final decision?");
});
it("never restores practice when a buyer has declined", async () => {
  const result = await review({ requestType: "decline" });
  expect(result.practice).toBeNull();
});
