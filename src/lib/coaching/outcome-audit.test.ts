import { expect, it } from "vitest";
import { auditOutcomes } from "./outcome-audit";
import sample from "../../../docs/outcomes.synthetic.json";
it("keeps missing, failed, mismatched and unlinked calls in the frozen cohort", () => {
  const result = auditOutcomes(sample);
  expect(result.totals).toEqual({
    expected: 5,
    imported: 4,
    reviewed: 3,
    verified: 2,
    usable: 1,
    crmWon: 4,
    verifiedWon: 2,
    needsAttention: 4,
  });
  expect(result.investigate.map((r) => r.issue)).toEqual([
    "status_mismatch",
    "missing_link",
    "missing_call",
    null,
  ]);
});
it("quarantines duplicate calls and links even across the cohort boundary", () => {
  const result = auditOutcomes({
    ...sample,
    imported: [...sample.imported, sample.imported[0], { ...sample.imported[1], call: "extra" }],
  });
  expect(result.extraCalls).toEqual(["extra"]);
  expect(result.investigate.slice(0, 2).map((x) => x.issue)).toEqual([
    "duplicate_call",
    "duplicate_link",
  ]);
});
it("rejects roster duplication, different cutoffs and unsupported fields", () => {
  expect(() =>
    auditOutcomes({ ...sample, expected: sample.expected.concat(sample.expected[0]) }),
  ).toThrow(/Duplicate/);
  expect(() => auditOutcomes({ ...sample, asOf: "2026-12-24T00:00:00Z" })).toThrow(/cutoff/);
  expect(() => auditOutcomes({ ...sample, transcript: "raw text" })).toThrow();
});
