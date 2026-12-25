import { expect, it } from "vitest";
import { evaluateCoaching } from "../coaching/evaluation";
const reference = ["observed", "missed", "unknown", "ineligible"].map((label, i) => ({
  id: "w" + i,
  call: "c" + (i % 2),
  behavior: "clarification",
  first: label,
  second: label,
  group: "ordinary",
}));
const predictions = reference.map((r) => ({
  id: r.id,
  decision: r.first,
  grounded: true,
  critical: false,
}));
it("separates citation support, exact decisions, coverage and critical errors", () => {
  const second = structuredClone(predictions);
  second[0].grounded = false;
  second[1].decision = "unknown";
  second[2].decision = "missed";
  second[2].critical = true;
  const result = evaluateCoaching({
    reference,
    revisions: [
      { name: "control", predictions },
      { name: "candidate", predictions: second },
    ],
  });
  expect(result.revisions[0].total).toMatchObject({
    calls: 2,
    eligible: 2,
    groundedPrecision: 1,
    eligibleRecall: 1,
    critical: 0,
  });
  expect(result.revisions[1].total).toMatchObject({
    citationSupport: 0.5,
    groundedPrecision: 0,
    eligibleRecall: 0,
    incorrectMisses: 1,
    critical: 1,
    unsupported: 1,
    failed: ["w0", "w1", "w2"],
  });
  expect(result.revisions[1].byBehavior.listening.groundedPrecision).toBeNull();
});
it("does not reward an evaluator that never commits", () => {
  const result = evaluateCoaching({
    reference,
    revisions: [
      { name: "empty", predictions: predictions.map((p) => ({ ...p, decision: "unknown" })) },
    ],
  });
  expect(result.revisions[0].total).toMatchObject({
    eligibleRecall: 0,
    groundedPrecision: null,
    abstentions: 4,
  });
});
it("rejects omitted or duplicate windows, raw text, extra records and unresolved labels", () => {
  for (const data of [
    predictions.slice(1),
    [...predictions, predictions[0]],
    predictions.map((p) => ({ ...p, transcript: "forbidden field" })),
    predictions.map((p) => ({ ...p, id: "duplicate" })),
  ])
    expect(() =>
      evaluateCoaching({ reference, revisions: [{ name: "test", predictions: data }] }),
    ).toThrow();
  const conflict = reference.map((r) => ({ ...r, second: "unknown" }));
  expect(() =>
    evaluateCoaching({ reference: conflict, revisions: [{ name: "test", predictions }] }),
  ).toThrow("disagreements");
});
