import { expect, it } from "vitest";
import {
  requestMissingSections,
  recoverSections,
} from "../../../supabase/functions/_shared/coaching/complete-review";
import { evidenceReviewTool } from "../../../supabase/functions/_shared/coaching/evidence-review";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
const input = { systemPrompt: "Verify all.", userPrompt: "unchanged", tool: evidenceReviewTool };
const saved = { coaching: { strengths: [] }, observable_conduct: [] };
it("keeps complete reviews byte identical and asks only for the absent section", () => {
  expect(requestMissingSections(input, saved)).toBe(input);
  const req = requestMissingSections(input, { coaching: saved.coaching });
  expect(req.tool?.parameters.required).toContain("observable_conduct");
  expect(req.tool?.parameters.required).not.toContain("coaching");
  expect(req.userPrompt).toBe(input.userPrompt);
  expect(input.tool.parameters.required).not.toContain("observable_conduct");
});
it("recovers supported sections without overwriting the summary or allowing spliced quotes", () => {
  const turns = sourceTurns(null, "Rep: What do you need?\nBuyer: More time please.");
  const result = {
    summary: "forged",
    coaching: {
      strengths: [{ point: "Asked a question", evidence_quote: "What do you need?" }],
      improvements: [{ point: "wrong speaker", evidence_quote: "More time please." }],
      next_call_focus: "made up",
    },
    observable_conduct: [
      {
        metric: "question_quality",
        observation: "Asked about needs",
        evidence_quote: "What do you need?",
      },
      { metric: "question_quality", observation: "joined", evidence_quote: "you need? More time" },
    ],
  };
  const r = recoverSections({ summary: "kept" }, result, turns);
  expect(r).toMatchObject({
    summary: "kept",
    coaching: { strengths: [{ point: "Asked a question" }], improvements: [], next_call_focus: "" },
  });
  expect(r.observable_conduct).toHaveLength(1);
  expect(recoverSections(saved, result, turns)).toBe(saved);
});
