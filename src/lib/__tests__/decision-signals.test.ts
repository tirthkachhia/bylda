import { it, expect } from "vitest";
import { decisionSignals } from "../../../supabase/functions/_shared/coaching/decision-signals";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
const source = sourceTurns(
  null,
  "Buyer: What else do you offer?\nRep: Several options.\nBuyer: Do you provide training?\nRep: I'll check and email you.\nRep: I can send the guide or set up a meeting.\nBuyer: What time would you call back?",
);
it("pairs decision questions with the reply while separating ownership from choice", () => {
  expect(decisionSignals(source, new Set(source.map((t) => t.turn_id)))).toEqual({
    buyerQuestions: [
      [0, 1],
      [2, 3],
    ],
    sellerPlans: [3],
    alternatives: [4],
  });
});
it("does not cross a masked turn to attribute an answer or disclose a hidden plan", () => {
  expect(decisionSignals(source, new Set([2, 4, 5]))).toEqual({
    buyerQuestions: [[2, null]],
    alternatives: [4],
  });
});
it("does not attribute a question in seller speech to the buyer", () => {
  expect(
    decisionSignals(
      source.map((t) => ({ ...t, speaker: "rep" as const })),
      new Set([0, 1, 2]),
    ),
  ).toEqual({});
});
