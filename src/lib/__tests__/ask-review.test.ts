import { expect, it } from "vitest";
import { normalizeAskAnswer } from "../../../supabase/functions/_shared/coaching/ask-evidence";
import {
  verifiedExamples,
  requestsAdvice,
  factualDraft,
  askReviewTool,
} from "../../../supabase/functions/_shared/coaching/ask-review";
import { evidenceReviewTool } from "../../../supabase/functions/_shared/coaching/evidence-review";
const question = "What discovery questions did the rep ask?";
const sources = ["Are you busy?", "What do you use for payroll?", "How many employees?"].map(
  (text, i) => ({
    text,
    id: String(i + 1),
    call_id: "call" + i,
    run_id: "run" + i,
    turn_id: 1,
    start_s: 0,
    speaker: "rep",
  }),
);
const make = (text = "Ben asked what the buyer uses for payroll.", source_ids = ["2"]) =>
  normalizeAskAnswer(
    {
      segments: [
        { text: "Ben asked about the buyer's budget.", source_ids: ["1"] },
        { text, source_ids },
      ],
    },
    sources,
  )!;
const missing = {
  claim_id: "answer-0",
  verdict: "insufficient",
  standalone_example: false,
  quotes: [],
};
const valid = {
  claim_id: "answer-1",
  verdict: "supported",
  standalone_example: true,
  quotes: [{ turn_id: 2, quote: "What do you use" }],
};
const review = { reviews: [missing, valid] };
it("keeps a separately verified discovery example and only its original citation", () => {
  const answer = verifiedExamples(make(), review, question, false)!;
  expect(answer.answer).toContain("payroll. [2]");
  expect(answer.answer).not.toContain("budget");
  expect(answer.citations).toEqual([sources[1]]);
  expect(answer.claims).toHaveLength(1);
  expect(askReviewTool.parameters.properties.reviews.items.required).toContain(
    "standalone_example",
  );
  expect(evidenceReviewTool.parameters.properties.reviews.items.required).not.toContain(
    "standalone_example",
  );
});
it("leaves a fully verified answer intact even if claims depend on each other", () => {
  const draft = normalizeAskAnswer(
    {
      segments: [
        { text: "Ben asked whether the buyer was busy.", source_ids: ["1"] },
        make().claims[1],
      ],
    },
    sources,
  )!;
  expect(
    verifiedExamples(
      draft,
      {
        reviews: [
          { ...missing, verdict: "supported", quotes: [{ turn_id: 1, quote: "Are you busy?" }] },
          valid,
        ],
      },
      question,
      false,
    ),
  ).toBe(draft);
});
it.each([
  "Compare Ben and James",
  "Who did best?",
  "How many calls?",
  "What next steps did Ben agree to?",
  "Did they close?",
  "How often did that happen?",
])("requires a whole answer for %s", (q) =>
  expect(verifiedExamples(make(), review, q, false)).toBeNull(),
);
it("rejects coaching, incomplete, contradictory or malformed reviews and dependent fragments", () => {
  expect(verifiedExamples(make(), review, question, true)).toBeNull();
  for (const reviews of [
    [valid],
    [missing, missing],
    [{ ...missing, verdict: "contradicted" }, valid],
    [missing, { ...valid, standalone_example: false }],
    [missing, { ...valid, quotes: [{ turn_id: 3, quote: "How many employees?" }] }],
    [missing, { ...valid, quotes: [{ turn_id: 2, quote: "What do you use today" }] }],
  ])
    expect(verifiedExamples(make(), { reviews }, question, false)).toBeNull();
  for (const text of ["He asked about payroll.", "Try: what do you use?", "Ben promised a demo."])
    expect(verifiedExamples(make(text), review, question, false)).toBeNull();
  expect(
    verifiedExamples(
      make(undefined, ["2", "3"]),
      {
        reviews: [
          missing,
          { ...valid, quotes: [...valid.quotes, { turn_id: 3, quote: "How many employees?" }] },
        ],
      },
      question,
      false,
    ),
  ).toBeNull();
});
it.each([
  "Did the buyer say enrollment was why they were busy, or did the rep suggest that?",
  "What did the rep recommend?",
  "What feedback did the buyer give?",
  "Was the pricing changed?",
  "Did the rep try another approach?",
  "What was said about the script?",
])("does not turn historical evidence into an unsolicited script for %s", (q) =>
  expect(requestsAdvice(q)).toBe(false),
);
it.each([
  "How could I respond to that?",
  "What did he suggest? Give me a better reply.",
  "What would you recommend?",
  "Can you coach Ben on discovery?",
  "What should she have said instead?",
  "Draft a follow-up email based on that.",
])("recognizes a genuine request for advice in %s", (q) => expect(requestsAdvice(q)).toBe(true));
it("removes unsolicited script segments before the evidence review", () => {
  const fact = { text: "The rep asked about pricing.", source_ids: ["1"] };
  expect(
    factualDraft({ segments: [fact, { text: "Try: What's your budget?", source_ids: ["2"] }] }),
  ).toEqual({ segments: [fact] });
});
