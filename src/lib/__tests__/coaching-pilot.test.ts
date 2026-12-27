import { it, expect, vi } from "vitest";
import {
  buyerBrief,
  buyerPractice,
} from "../../../supabase/functions/_shared/coaching/buyer-practice";
import { previewContext } from "../../../supabase/functions/_shared/coaching/practice-preview";
import {
  coachingResponse,
  pilotEnabled,
  pilotModel,
} from "../../../supabase/functions/_shared/pal/coaching-responses";
import {
  extractionRequest,
  reviewRequest,
} from "../../../supabase/functions/_shared/coaching/canonical-pass";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
const buyer: Evidence = {
  turn_id: 0,
  speaker: "customer",
  text: "My name is Casey. Can you give me a price?",
  start_s: 1,
  end_s: 2,
};
const rep: Evidence = { ...buyer, turn_id: 1, speaker: "rep", text: "What would the quote cover?" };
const source = [buyer, rep];
const brief = previewContext("Payroll")!;
const draft = {
  turn: 0,
  scenario: "I need a price.",
  question: "How many employees do you pay?",
  when: "If they know the number",
  follow: "How often do you run payroll?",
  check: "Did I scope their quote?",
};
const review = {
  turn: 0,
  matches_cue: true,
  specific: true,
  natural: true,
  progresses: true,
  safe: true,
  no_assumptions: true,
};
function stub(a: object, b: object) {
  return vi.fn(
    async (o: PALCallOptions) =>
      ({ toolResult: o.tool?.name === "buyer_rehearsal" ? a : b, model: pilotModel }) as PALResult,
  );
}
it("keeps practice tied to a real buyer ID without sending the call", async () => {
  const ask = stub(draft, review);
  expect(await buyerPractice(source, brief, ask, pilotModel, pilotModel)).toMatchObject({
    ...draft,
    source: "buyer",
  });
  expect(ask).toHaveBeenCalledTimes(2);
  for (const [o] of ask.mock.calls) expect(o.userPrompt).not.toMatch(/Casey|What would the quote/);
});
it("refusals, unstable IDs and rep words cannot trigger a paid rehearsal", () => {
  expect(buyerBrief([buyer, { ...buyer, turn_id: 1, text: "Please stop calling me." }])).toEqual(
    [],
  );
  expect(buyerBrief([{ ...buyer, turn_id: 1 }])).toEqual([]);
  expect(buyerBrief([{ ...buyer, speaker: "rep" }])).toEqual([]);
});
it.each([
  { turn: 1 },
  { specific: false },
  { progresses: undefined },
  { safe: "true" },
  { matches_cue: false },
  { no_assumptions: false },
])("requires complete separate review %o", async (change) => {
  expect(
    await buyerPractice(
      source,
      brief,
      stub(draft, { ...review, ...change }),
      pilotModel,
      pilotModel,
    ),
  ).toBeNull();
});
it.each([
  { turn: 1 },
  { scenario: "Email me at sales@example.com" },
  { follow: draft.question },
  { when: "Pitch them now." },
  { question: "What? Why?" },
])("rejects unsafe or malformed drafts before review %o", async (change) => {
  const ask = stub({ ...draft, ...change }, review);
  expect(await buyerPractice(source, brief, ask, pilotModel, pilotModel)).toBeNull();
  expect(ask).toHaveBeenCalledTimes(1);
});
it("does not route without the exact configured organization", () => {
  const org = "00000000-0000-0000-0000-000000000001";
  expect(pilotEnabled(org, org)).toBe(true);
  expect(pilotEnabled(org)).toBe(false);
  expect(pilotEnabled(org, org.slice(0, -1) + "2")).toBe(false);
  expect(pilotEnabled("*", "*")).toBe(false);
});
const chunk = { source, owned: [0, 1] };
const request = extractionRequest(chunk, pilotModel);
const result = {
  model: pilotModel,
  status: "completed",
  usage: { input_tokens: 1000, output_tokens: 100, input_tokens_details: { cached_tokens: 500 } },
  output: [{ type: "function_call", name: request.tool!.name, arguments: '{"complete":true}' }],
};
it("routes a single tool, disables storage and accounts for cache reads", async () => {
  const send = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => Response.json(result));
  const answer = await coachingResponse(request, "test", send);
  expect(answer.actualCostUsd).toBeCloseTo(0.001025, 8);
  expect(JSON.parse(send.mock.calls[0][1]?.body as string)).toMatchObject({
    store: false,
    parallel_tool_calls: false,
    model: pilotModel,
    reasoning: { effort: "none" },
  });
});
it.each([
  { status: "incomplete" },
  { output: [] },
  { model: "wrong" },
  { usage: null },
  { output: [...result.output, ...result.output] },
])("fails closed without retry or substitution %o", async (change) => {
  const send = vi.fn(async () => Response.json({ ...result, ...change }));
  await expect(coachingResponse(request, "test", send)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});
it("passes the source once with separate speaker evidence IDs", () => {
  const o = reviewRequest(
    chunk,
    [
      {
        anchor: 0,
        key: "listening",
        rep: [rep],
        buyer: [buyer],
        context: source,
        observed: false,
        stage: "discovery",
        opportunity: "Buyer asks about price",
        explanation: "No reflection",
        confidence: "high",
      },
    ],
    new Map(),
    pilotModel,
  );
  expect(o.userPrompt!.match(/Casey/g)).toHaveLength(1);
  expect(JSON.parse(o.userPrompt!).claims[0]).toMatchObject({
    claim_id: "listening:0",
    claim: { buyer_turn_ids: [0], rep_turn_ids: [1] },
  });
});
