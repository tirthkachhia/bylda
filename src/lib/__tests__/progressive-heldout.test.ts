import {
  privateReference,
  cleanHandoff,
  repeatsApproval,
} from "../../../supabase/functions/_shared/coaching/progressive-coach";
import { expect, it, vi } from "vitest";
import {
  decisionWindow,
  longCallBudget,
} from "../../../supabase/functions/_shared/coaching/decision-window";
import {
  decisionContext,
  progressiveCoach,
} from "../../../supabase/functions/_shared/coaching/progressive-coach";
import {
  makeBrief,
  supportsSharedDetails,
} from "../../../supabase/functions/_shared/coaching/progressive-analysis";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALResult } from "../../../supabase/functions/_shared/pal/types";
const turns: Evidence[] = Array.from({ length: 500 }, (_, turn_id) => ({
  turn_id,
  speaker: turn_id % 2 ? "rep" : "customer",
  text: "A substantive statement about the current procedure and business needs.",
  start_s: null,
  end_s: null,
}));
const brief = { final: [490, 491], anchors: [210, 211, 490, 491] };
const opts = { budget: longCallBudget, playbook: null, policies: [], outputLanguage: "English" };
it("uses the larger budget only with explicit eligibility and no custom policy", () => {
  expect(supportsSharedDetails(turns, opts)).toBe(false);
  expect(supportsSharedDetails(turns, { ...opts, intent: true })).toBe(true);
  expect(supportsSharedDetails(turns, { ...opts, intent: true, policies: [{}] })).toBe(false);
  expect(supportsSharedDetails(turns, { ...opts, intent: true, budget: 32000 })).toBe(false);
});
it("retains exact source IDs and full exchanges near the cue and close", () => {
  const src = turns.map((t) => (t.turn_id === 88 ? { ...t, text: "Please stop calling me." } : t));
  const w = decisionWindow(src, brief);
  expect(w.partial).toBe(true);
  expect(w.text.length).toBeLessThanOrEqual(14000);
  for (const i of [0, 88, 209, 210, 211, 212, 490, 491, 499]) expect(w.visible.has(i)).toBe(true);
  expect(w.text).toContain("88B Please stop calling me.");
  expect(decisionWindow(src.slice(0, 10), { final: [], anchors: [] }).partial).toBe(false);
});
it("keeps ambiguity and historical context out of commitments and invalid IDs out of context", () => {
  expect(decisionContext(turns, [12, 13, 13, 999, "18"], [13, 18])).toEqual({
    background: [12],
    ambiguous: [13, 18],
  });
  expect(
    makeBrief({ decision_turn_ids: [15, 16], final_state: { turn_ids: [499] } }, turns),
  ).toEqual({ final: [499], anchors: [499, 15, 16] });
});
it("denies claims about unseen turns and prevents the default pilot from using experimental windows", async () => {
  const w = decisionWindow(turns, brief);
  const omitted = turns.find((t) => !w.visible.has(t.turn_id))!.turn_id;
  const ask = vi.fn(
    async () =>
      ({ toolResult: { evidence: [210, 211], actionEvidence: [omitted] } }) as unknown as PALResult,
  );
  await expect(progressiveCoach(turns, "Offer", ask, brief)).rejects.toThrow(
    "Invalid coaching source",
  );
  expect(ask).not.toHaveBeenCalled();
  await expect(progressiveCoach(turns, "Offer", ask, brief, "intent")).rejects.toThrow(
    "Unseen evidence",
  );
  expect(ask).toHaveBeenCalledOnce();
});
it("preserves a reference to missing details while rejecting actual identifiers and instructions", () => {
  expect(privateReference("They will get their account number after 2:30.")).toBe(
    "They will get their private detail after 2:30.",
  );
  for (const unsafe of [
    "Their account number is 123456789.",
    "The account number after 9:30 is 324",
    "Text me the account number after lunch.",
    "The account number after one.",
    "My account number, 12.",
    "Use my account number after lunch and the account number is abc.",
  ])
    expect(privateReference(unsafe)).toBe("");
});
it("checks every sentence of an extended handoff without silent truncation", () => {
  const long = ("A".repeat(190) + ". ").repeat(4).trim();
  expect(cleanHandoff(long)).toBe(long);
  expect(cleanHandoff(long + " password")).toBe("");
  expect(cleanHandoff(long + " test@example.com")).toBe("");
  expect(cleanHandoff(long + "A".repeat(250))).toBe("");
});
it("doesn't repeat the known approval decision or replace a distinct question", () => {
  expect(repeatsApproval("They must confirm a call.", "What decision do they need to make?")).toBe(
    true,
  );
  expect(repeatsApproval("I must forward this summary.", "Who decides?")).toBe(false);
  expect(
    repeatsApproval("They must approve this.", "What information would help them make a decision?"),
  ).toBe(false);
});
it("keeps a late reversal and response together even when many earlier turns were selected", () => {
  const changed = turns.map((t) =>
    t.turn_id === 410
      ? { ...t, text: "That earlier amount was wrong. The new total is 32 dollars a month." }
      : t,
  );
  const selected = decisionWindow(changed, {
    anchors: Array.from({ length: 48 }, (_, i) => i * 4),
    final: [497, 498],
  });
  for (const i of [409, 410, 411, 412, 497, 498]) expect(selected.visible.has(i)).toBe(true);
  expect(selected.text.length).toBeLessThanOrEqual(14000);
});
