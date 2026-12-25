import { expect, it, vi } from "vitest";
import {
  callCorrection,
  correctionCandidates,
} from "../../../supabase/functions/_shared/coaching/call-correction";
import { emptySalesContext } from "../../../supabase/functions/_shared/coaching/sales-context";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
const source = sourceTurns(
  null,
  "Rep: Is this about your request?\nBuyer: I'm busy at my office.\nRep: Is budget or time the issue?\nBuyer: Another detail appears later.",
);
const context = {
  ...emptySalesContext,
  industry: "Software",
  offer: "A workflow review",
  playbook:
    "Clarification: Thank them and end the conversation.\nClarification: Ask what drives the cost concern.\nDiscovery: Ask about current tools.",
  wins: "Hidden reference",
};
const observation = {
  anchor: 0,
  behavior_key: "discovery",
  observed: true,
  evidence: { buyer: [source[1]], rep: [source[2]] },
  coaching_canonical_disputes: [],
};
const audit = {
  buyer_id: 1,
  rep_id: 2,
  cue_present: true,
  response_present: true,
  offers_to_stop: false,
  verdict: "supported",
};
const draft = { topic: "workflow review", style: "thank_and_end" };
const review = { verdict: "supported", safe: true, aligned: true };
async function run({
  turns = source,
  profile = context,
  check = audit,
  reply = draft as Record<string, unknown>,
  judge = review,
} = {}) {
  const results = [check, reply, judge];
  const ask = vi.fn(
    async (o: PALCallOptions) => ({ toolResult: results.shift(), model: o.model }) as PALResult,
  );
  const candidate = correctionCandidates(turns, [])[0];
  const result = await callCorrection(
    candidate,
    { version: 4, context: profile },
    ask,
    "writer",
    "reviewer",
  );
  return { result, prompts: ask.mock.calls.map(([o]) => JSON.parse(o.userPrompt!)) };
}
it("keeps the diagnosis independent of the manager, the rewrite blind to speech and both blind to hindsight", async () => {
  const { result, prompts } = await run();
  expect(result).toMatchObject({
    buyer: 1,
    rep: 2,
    guided: true,
    line: "Thanks for your time. Let’s leave our conversation about workflow review here.",
  });
  expect(JSON.stringify(prompts[0])).not.toContain(context.offer);
  expect(prompts[1].workspace.guidance).toBe("Thank them and end the conversation.");
  expect(JSON.stringify(prompts[1])).not.toContain("my office");
  expect(JSON.stringify(prompts)).not.toMatch(
    /Hidden reference|detail appears later|current tools/,
  );
  const changed = await run({
    profile: { ...context, enabled: false, offer: "A scheduling service" },
    reply: { topic: "scheduling service", style: "offer_pause" },
  });
  expect(changed.prompts[0]).toEqual(prompts[0]);
  expect(changed.prompts[1].workspace.guidance).toBeNull();
  expect(changed.result?.mistake).toBe(result?.mistake);
  expect(changed.result?.line).toMatch(/pause our conversation about scheduling service here\?$/);
});
it("blocks competing findings and disputed discovery, while preserving undisputed discovery credit", () => {
  expect(correctionCandidates(source, [observation])[0].credited).toBe(true);
  for (const overlap of [
    { observed: false },
    { behavior_key: "listening" },
    { coaching_canonical_disputes: [{ status: "open" }] },
    { coaching_canonical_disputes: [{ status: "rejected" }] },
  ])
    expect(correctionCandidates(source, [{ ...observation, ...overlap }])).toEqual([]);
});
it.each([
  "Rep: Is this a better time to talk about budget?",
  "Rep: Shall we pause?",
  "Unknown: Time or budget?",
  "Rep: Is it time or budget?\nRep: Let's stop here.",
  "Rep: Is it time or budget?\nBuyer: Don't call me.",
])("skips ambiguous, repaired or refused exchanges (%s)", (tail) => {
  expect(correctionCandidates(sourceTurns(null, "Buyer: I'm busy.\n" + tail), [])).toEqual([]);
});
it.each([
  { rep_id: 1 },
  { buyer_id: 2 },
  { cue_present: false },
  { response_present: false },
  { offers_to_stop: true },
  { verdict: "insufficient" },
])("withholds before drafting when verification fails (%j)", async (change) => {
  const { result, prompts } = await run({ check: { ...audit, ...change } });
  expect(result).toBeNull();
  expect(prompts).toHaveLength(1);
});
it.each([
  { topic: "life insurance" },
  { topic: "wrong@email.com" },
  { style: "ask for money" },
  { style: "offer_pause" },
])("rejects invented or unsuitable wording (%j)", async (change) => {
  expect((await run({ reply: { ...draft, ...change } })).result).toBeNull();
});
it.each([{ aligned: false }, { safe: false }, { verdict: "insufficient" }])(
  "rejects an unapproved line (%j)",
  async (change) => {
    expect((await run({ judge: { ...review, ...change } })).result).toBeNull();
  },
);
it("routes affordability and switching to the appropriate guidance", async () => {
  for (const [exchange, line, focus] of [
    [
      "Buyer: That is too expensive.\nRep: We could offer a discount.",
      "What makes the workflow review feel expensive?",
      "cost concern",
    ],
    [
      "Buyer: We already use another tool.\nRep: Switch to us.",
      "What would you keep about your current workflow?",
      "current tools",
    ],
  ]) {
    const turns = sourceTurns(null, "Rep: What do you think?\n" + exchange);
    const { result, prompts } = await run({ turns, reply: { line } });
    expect(result?.line).toEqual(line);
    expect(prompts[1].workspace.guidance).toContain(focus);
  }
});
