import { it, expect, vi } from "vitest";
import { compactNativeReview } from "../../../supabase/functions/_shared/coaching/efficient-review";
import { evidenceReviewTool } from "../../../supabase/functions/_shared/coaching/evidence-review";
import {
  conflictingTimeEvidence,
  retainClause,
  terraFirst,
} from "../../../supabase/functions/_shared/coaching/terra-first";
import {
  coachingResponse,
  pilotModel,
  reviewModel,
} from "../../../supabase/functions/_shared/pal/coaching-responses";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
const t = (id: number, speaker: Evidence["speaker"], text: string): Evidence => ({
  turn_id: id,
  speaker,
  text,
  start_s: null,
  end_s: null,
});
const source = [
  t(0, "rep", "We could call tomorrow at 9:30 or 10:00."),
  t(1, "customer", "9:30"),
  t(2, "rep", "I'll call you tomorrow at 10:00."),
];
const raw = {
  need: "They want a callback.",
  coaching: "Clarify the time.",
  next: "Callback agreed at 9:30 but rep later said 10:00.",
  scenario: "Scheduling depends on the end of my shift.",
  question: "When does your shift end?",
  when: "If they finish at four, ask about the afternoon.",
  follow: "Would a call after four work?",
  evidence: [1, 0, 2],
  marks: "",
};
function mock(issues: unknown[], card = raw) {
  return vi.fn(
    async (o: PALCallOptions): Promise<PALResult> => ({
      model: o.model ?? pilotModel,
      content: "",
      provider: "openai",
      credits: 0,
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: 0,
      actualCostUsd: 0,
      toolResult: o.model === pilotModel ? card : { issues, verified: [] },
    }),
  );
}
it("retains a time conflict when an audit challenges the commitment, without accepting a booking", async () => {
  const ask = mock([{ field: "next", id: 1, verdict: "contradicted" }]);
  const r = await terraFirst(source, "Scheduling", ask);
  expect(r.card.next).toContain("9:30");
  expect(r.card.next).toContain("10:00");
  expect(r.card.next).not.toContain("agreed");
  expect(r.card.when).toBe("If they finish at four");
  expect(ask).toHaveBeenCalledTimes(2);
});
it("does not synthesize conflicts from missing, equal, reversed or unidentified times", () => {
  for (const v of [
    [source[0], source[1]],
    [source[1], t(2, "unknown", "10:00")],
    [source[1], t(2, "rep", "9:30")],
    [source[1], t(2, "rep", "12:00")],
  ])
    expect(conflictingTimeEvidence(raw.next, v)).toBeNull();
});
it("blocks unsafe or unsupported replacement clauses", () => {
  for (const value of [
    "We guaranteed a call.",
    "They paid for the call.",
    "Buyer booked a call tomorrow.",
    "The call is at 15:15.",
  ])
    expect(retainClause(value, "call", source, 1, 2)).toBe("");
  expect(retainClause("The call time is unclear.", "call", source, 1, 2)).toBeTruthy();
  expect(retainClause("The call time is unclear.", "call", source, 1, 1)).toBe("");
});
it("keeps independently checked practice when the need is disputed and preserves opt-outs", async () => {
  const draft = { ...raw, need: "Buyer asks about legal eligibility." };
  const checks = [
    { field: "need", id: 1, verdict: "contradicted" },
    { field: "next", id: 2, verdict: "supported" },
    { field: "script", id: 1, verdict: "supported" },
  ];
  const response = await terraFirst(source, "Scheduling", mock(checks, draft));
  expect(response.practice).not.toBeNull();
  const stopped = await terraFirst(
    [...source, t(3, "customer", "Do not call me.")],
    "Scheduling",
    mock(checks, draft),
  );
  expect(stopped.practice).toBeNull();
});
const review = (turn: Evidence) => ({
  systemPrompt: "Check",
  tool: evidenceReviewTool,
  userPrompt: JSON.stringify({
    source_turns: source,
    claims: [
      {
        claim_id: "id",
        claim: { rep_evidence: [turn], buyer_evidence: [source[1]], context_evidence: [source[0]] },
      },
    ],
  }),
});
it("passes each exact turn once and retains provable role references", () => {
  const input = review(source[2]);
  const output = compactNativeReview(input);
  const obj = JSON.parse(output.userPrompt!);
  expect(obj.turns).toEqual(source.map((s) => [s.turn_id, s.speaker, s.text]));
  expect(obj.claims[0].claim).toEqual({
    rep_evidence: [2],
    buyer_evidence: [1],
    context_evidence: [0],
  });
  expect(input.userPrompt).toContain("source_turns");
  expect(() => compactNativeReview(review({ ...source[2], text: "Substituted quote" }))).toThrow(
    "Inconsistent",
  );
  expect(() => compactNativeReview(review({ ...source[2], speaker: "customer" }))).toThrow(
    "Inconsistent",
  );
});
it.each([pilotModel, reviewModel])(
  "counts a discount only when the service confirms Flex for %s",
  async (model) => {
    const results = [];
    for (const tier of [undefined, "default", "flex"]) {
      const ask: PALCallOptions = { ...review(source[2]), model, serviceTier: "flex" };
      const r = await coachingResponse(ask, "stub", async (_, o) => {
        expect(JSON.parse(String(o?.body)).service_tier).toBe("flex");
        return Response.json({
          model,
          status: "completed",
          service_tier: tier,
          usage: {
            input_tokens: 200,
            output_tokens: 50,
            input_tokens_details: { cache_write_tokens: 10, cached_tokens: 40 },
          },
          output: [
            { type: "function_call", name: evidenceReviewTool.name, arguments: '{"reviews":[]}' },
          ],
        });
      });
      results.push(r.actualCostUsd);
    }
    expect(results[0]).toBe(results[1]);
    expect(results[2]).toBe(results[0] / 2);
  },
);

it("distinguishes a negated guarantee from a promise and still requires review", async () => {
  const checks = [{ field: "next", id: 2, verdict: "supported" }];
  const ask = mock(checks, {
    ...raw,
    next: "The rep discussed a quote, but a discount was not guaranteed.",
  });
  const r = await terraFirst(source, "Scheduling", ask);
  expect(r.card.next).toContain("not guaranteed");
  expect(ask).toHaveBeenCalledTimes(2);
  await expect(
    terraFirst(
      source,
      "Scheduling",
      mock(checks, { ...raw, next: "The rep guaranteed a discount." }),
    ),
  ).rejects.toThrow("Incomplete findings");
});
it("keeps a callback if the buyer explicitly invited it, while respecting a reversal", async () => {
  const turns = [
    t(0, "rep", "We can check in another day."),
    t(1, "customer", "You can call us back then."),
    t(2, "rep", "I don't know the date. I'll circle back next year."),
  ];
  const ask = mock(
    [
      {
        field: "next",
        id: 1,
        other: 2,
        verdict: "partial",
        retained: "Buyer agreed to a callback at an unknown time.",
      },
    ],
    { ...raw, next: "Rep and buyer agreed to a callback next year, exact date unclear." },
  );
  const r = await terraFirst(turns, "Scheduling", ask);
  expect(r.card.next).toContain("welcomed a callback");
  expect(r.card.next).toContain("next year");
  const after = await terraFirst(
    [...turns, t(3, "customer", "Please do not call me.")],
    "Scheduling",
    ask,
  );
  expect(after.card.next).not.toContain("welcomed");
  expect(after.practice).toBeNull();
});
