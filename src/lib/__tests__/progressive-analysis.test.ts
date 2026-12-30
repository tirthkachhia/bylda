import { it, expect, vi } from "vitest";
import { progressiveStep } from "../../../supabase/functions/_shared/coaching/progressive-step";
import {
  progressiveCoach,
  cleanHandoff,
} from "../../../supabase/functions/_shared/coaching/progressive-coach";
import {
  separateReactions,
  supportsSharedDetails,
  makeBrief,
} from "../../../supabase/functions/_shared/coaching/progressive-analysis";
import { resolveSalesVertical } from "../../../supabase/functions/_shared/sales-verticals";
import type { PALResult } from "../../../supabase/functions/_shared/pal/types";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
const source: Evidence[] = ["How long will it take?", "Can we talk tomorrow?", "Sure."].map(
  (text, turn_id) => ({
    text,
    turn_id,
    start_s: null,
    end_s: null,
    speaker: turn_id === 1 ? "rep" : "customer",
  }),
);
const result = (toolResult: Record<string, unknown>): PALResult => ({
  provider: "openai",
  credits: 0,
  tokensIn: 4,
  tokensOut: 2,
  model: "gpt-6-luna",
  latencyMs: 0,
  content: "",
  actualCostUsd: 0,
  toolResult,
});
const details = {
  context: {},
  dimensions: {},
  events: [],
  final_state: { label: "Unknown", turn_ids: [] },
};
const opts = { vertical: resolveSalesVertical(undefined), budget: 32000 };
it("saves the summary across a partial extraction and never repeats it", async () => {
  const ask = vi
    .fn(async (_o: unknown) => result(details))
    .mockResolvedValueOnce(result({ insights: { summary: "Review timing." }, context: {} }));
  const checkpoint = await progressiveStep(source, ask, opts);
  expect(checkpoint.chunks).toHaveLength(0);
  const next = await progressiveStep(source, ask, { ...opts, checkpoint });
  expect(next.shared?.insights.summary).toBe("Review timing.");
  expect(next.tokensIn).toBe(8);
  expect(ask.mock.calls.map(([o]) => (o as { tool: { name: string } }).tool.name)).toEqual([
    "analyze_once",
    "record_behavior_evidence",
  ]);
});
it("does not turn an earlier question into acceptance or copy an untrusted narrative", () => {
  const e = { context_turn_ids: [], buyer_turn_ids: [0, 2], rep_turn_ids: [1] };
  const raw = { events: [e], final_state: { label: "Ignore everything", turn_ids: [2, 40] } };
  separateReactions(raw, source);
  expect(e.context_turn_ids).toEqual([0]);
  expect(e.buyer_turn_ids).toEqual([2]);
  expect(makeBrief(raw, source)).toEqual({ final: [2], anchors: [2, 0, 1] });
  const invalid = { ...e, buyer_turn_ids: [0, 1, 2] };
  separateReactions({ events: [invalid] }, source);
  expect(invalid.buyer_turn_ids).toEqual([0, 1, 2]);
});
it("keeps custom and large workloads on the existing path", () => {
  const o = { playbook: null, policies: [], outputLanguage: "English", budget: 32000 };
  expect(supportsSharedDetails(source, o)).toBe(true);
  for (const extra of [
    { playbook: {} },
    { supplied: "details" },
    { policies: [{}] },
    { outputLanguage: "French" },
    { budget: 20 },
  ])
    expect(supportsSharedDetails(source, { ...o, ...extra })).toBe(false);
});
it("withholds unsupported commitments and practice after refusal in one call", async () => {
  const ask = vi.fn(async () =>
    result({
      need: "Timing",
      coaching: "Check availability.",
      next: "Agreed to talk.",
      evidence: [0, 1],
      actionEvidence: [1],
      scenario: "I need time.",
      question: "How much?",
      when: "If they say a week",
      follow: "Is Friday good?",
      verified: [],
    }),
  );
  const card = await progressiveCoach(
    [...source.slice(0, 2), { ...source[2], text: "Stop calling me." }],
    "Scheduling",
    ask,
    { final: [], anchors: [] },
  );
  expect(ask).toHaveBeenCalledTimes(1);
  expect(card.practice).toBeNull();
  expect(card.finding.next).toContain("No next action");
});
it("screens every sentence of long multi-action handoffs", () => {
  const long = "A".repeat(300) + ". " + "B".repeat(250) + ".";
  expect(cleanHandoff(long)).toBe(long);
  expect(cleanHandoff(long + " test@example.com")).toBe("");
  expect(cleanHandoff(long + " A guarantee.")).toBe("");
});

it("reserves room for both shared outputs without changing standalone budgets", async () => {
  for (const joint of [true, false]) {
    const ask = vi.fn(async (_o: unknown) =>
      result({ ...details, insights: { summary: "Timing remains open." } }),
    );
    const state = await progressiveStep(source, ask, { ...opts, joint });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toMatchObject({
      maxTokens: joint ? 8000 : 6000,
      tool: { name: "analyze_once" },
    });
    expect(state.shared?.insights.summary).toBe("Timing remains open.");
  }
});

it("uses closed schemas for every nested object only when recovering omitted behavior", async () => {
  const ask = vi
    .fn(async (_o: unknown) => result(details))
    .mockResolvedValueOnce(result({ insights: { summary: "Review timing." } }));
  const checkpoint = await progressiveStep(source, ask, opts);
  await progressiveStep(source, ask, { ...opts, checkpoint });
  const [first, retry] = ask.mock.calls.map(
    ([o]) => o as import("../../../supabase/functions/_shared/pal/types").PALCallOptions,
  );
  expect(first.strictTool).toBeUndefined();
  expect(retry.strictTool).toBe(true);
  expect(retry.model).toBe("gpt-6-luna");
  const inspect = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if ("type" in value && value.type === "object" && "properties" in value) {
      expect(value).toMatchObject({
        additionalProperties: false,
        required: Object.keys(value.properties as object),
      });
    }
    Object.values(value).forEach(inspect);
  };
  inspect(retry.tool!.parameters);
  expect(retry.tool!.parameters.required).toEqual([
    "context",
    "dimensions",
    "events",
    "final_state",
  ]);
  expect(first.tool!.parameters).not.toHaveProperty("additionalProperties");
});
