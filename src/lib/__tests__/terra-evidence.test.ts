import { it, expect, vi } from "vitest";
import {
  evidenceRevision,
  evidenceTranscript,
  intentIndex,
  neutralFinding,
} from "../../../supabase/functions/_shared/coaching/terra-evidence";
import { deliverEvidence } from "../../../supabase/functions/_shared/coaching/terra-delivery";
import {
  evidenceEnabled,
  terraOffer,
  currentPacket,
} from "../../../supabase/functions/_shared/coaching/terra-route";
import { terraFirst } from "../../../supabase/functions/_shared/coaching/terra-first";
import {
  pilotModel,
  reviewModel,
} from "../../../supabase/functions/_shared/pal/coaching-responses";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
const t = (turn_id: number, speaker: Evidence["speaker"], text: string) => ({
  turn_id,
  speaker,
  text,
  start_s: null,
  end_s: null,
});
const source = [
  t(0, "customer", "What is the cost?"),
  t(1, "rep", "I can call tomorrow."),
  t(2, "customer", "Please call on Friday instead."),
  t(3, "customer", "My password is private."),
];
const draft = {
  need: "They asked about cost.",
  coaching: "Clarify cost before scheduling.",
  next: "Friday was proposed.",
  marks: "",
  evidence: [0, 1, 2],
  scenario: "What will that cost?",
  question: "How many seats would you need?",
  when: "If they want four seats",
  follow: "Which four roles need access?",
};
const answer = (model: string, toolResult: Record<string, unknown>): PALResult => ({
  model,
  toolResult,
  content: "",
  tokensIn: 5,
  tokensOut: 3,
  provider: "openai",
  latencyMs: 1,
  actualCostUsd: 0.001,
  credits: 1,
});
function model(data: typeof draft, unsafe = false) {
  return vi.fn(async (o: PALCallOptions) => {
    if (o.model === pilotModel) return answer(pilotModel, data);
    return answer(reviewModel, {
      issues: Object.keys(JSON.parse(o.userPrompt!).risks).map((field) => ({
        field,
        id: unsafe ? 3 : 1,
        verdict: "supported",
        reason: "Buyer proposed Friday.",
      })),
      verified: [],
    });
  });
}
it("keeps the ending, cue provenance and screened IDs in the full transcript", () => {
  expect(evidenceTranscript(source)).toContain("2B Please call on Friday instead.\n3B [omitted]");
  expect(intentIndex(source)).toEqual({ price_request: [0] });
});
it("shares a verified packet across practice without another generation", async () => {
  const ask = model(draft);
  const r = await terraFirst(source, "Software", ask, "evidence");
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask.mock.calls[0][0].reasoningEffort).toBe("low");
  expect(ask.mock.calls[0][0].userPrompt).toContain("Friday instead");
  expect(r.ontology.outcome).toBe("unknown");
  expect(r.revision).toBe(evidenceRevision);
  expect(
    currentPacket([{ complete: true, terra: r }], source, evidenceRevision)?.practice?.question,
  ).toBe(draft.question);
  expect(currentPacket([{ complete: true, terra: r }], source)).toBeNull();
});
it("avoids a second pass without sensitive claims or proposed marks", async () => {
  const ask = model({ ...draft, next: "No further step was discussed." });
  await terraFirst(source, "Software", ask, "evidence");
  expect(ask).toHaveBeenCalledTimes(1);
});
it("reviews every field after a dropped citation, rejecting invalid proof", async () => {
  const card = { ...draft, evidence: [0, 1, 2, 3] };
  const ask = model(card);
  const r = await terraFirst(source, "Software", ask, "evidence");
  expect(r.card.evidence).toEqual([0, 1, 2]);
  expect(Object.keys(JSON.parse(ask.mock.calls[1][0].userPrompt!).risks).sort()).toEqual([
    "coaching",
    "need",
    "next",
    "script",
  ]);
  await expect(terraFirst(source, "Software", model(card, true), "evidence")).rejects.toThrow(
    "Unverified",
  );
  await expect(
    terraFirst(source, "Software", model({ ...draft, evidence: [0, 1, 88] }), "evidence"),
  ).rejects.toThrow("Invalid evidence");
});
it("removes generic private references and rejects identifiers and directions", () => {
  expect(neutralFinding("They lack an account number they cannot access.")).toContain(
    "private detail",
  );
  for (const s of [
    "The account number is 123.",
    "Send the account number.",
    "The account number: ABC",
    "The account number 123.",
  ])
    expect(neutralFinding(s)).toBe("");
});
it("honors a contact stop even if a verifier passes all fields", async () => {
  const turns = [...source, t(4, "customer", "Do not contact me again.")];
  const r = await terraFirst(turns, "Software", model(draft), "evidence");
  expect(r.practice).toBeNull();
});
it("only retries a capacity-rejected Flex review, never an ambiguous failure or primary", async () => {
  const o = { model: reviewModel, systemPrompt: "Check" };
  const e = Error("Coaching model unavailable (429)");
  const send = vi.fn().mockRejectedValueOnce(e).mockResolvedValue(answer(reviewModel, {}));
  await deliverEvidence(o, true, send);
  expect(send.mock.calls.map(([v]) => v.serviceTier)).toEqual(["flex", undefined]);
  for (const [options, error] of [
    [o, Error("timeout")],
    [{ ...o, model: pilotModel }, e],
  ] as const) {
    const fail = vi.fn().mockRejectedValue(error);
    await expect(deliverEvidence(options, true, fail)).rejects.toThrow(error);
    expect(fail).toHaveBeenCalledTimes(1);
  }
});
it("requires matching server organization flags and isolates the new cache", async () => {
  const org = "00000000-0000-0000-0000-000000000001";
  vi.stubGlobal("Deno", {
    env: { get: (key: string) => (key === "BYLDA_TERRA_FIRST_ORG" ? org : undefined) },
  });
  try {
    expect(evidenceEnabled(org)).toBe(false);
    vi.stubGlobal("Deno", { env: { get: () => org } });
    expect(evidenceEnabled(org)).toBe(true);
    expect(evidenceEnabled(org + "2")).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
  expect((await terraOffer(null, "Software", evidenceRevision))?.key).not.toBe(
    (await terraOffer(null, "Software"))?.key,
  );
});
it("does not turn unsupported, missing or duplicate verdicts into an agreement", async () => {
  for (const issues of [
    [],
    [{ id: 2, field: "next", verdict: "supported" }],
    [{ id: 2, field: "next", reason: "No approval", verdict: "contradicted" }],
    Array(2).fill({ id: 1, field: "next", reason: "Time offered", verdict: "supported" }),
  ]) {
    const r = await terraFirst(
      source,
      "Software",
      async (o) =>
        o.model === pilotModel
          ? answer(pilotModel, draft)
          : answer(reviewModel, { issues, verified: [] }),
      "evidence",
    );
    expect(r.finding.next).toBe("No next action could be verified.");
  }
});
it("withholds an unsupported handoff without losing an independently verified need", async () => {
  const card = { ...draft, evidence: [0, 1, 2, 3] };
  const r = await terraFirst(
    source,
    "Software",
    async (o) =>
      o.model === pilotModel
        ? answer(pilotModel, card)
        : answer(reviewModel, {
            verified: [],
            issues: ["need", "coaching", "next", "script"].map((field) => ({
              field,
              reason: "Time was corrected.",
              id: 2,
              verdict: field === "next" ? "contradicted" : "supported",
            })),
          }),
    "evidence",
  );
  expect(r.card.need).toBe(draft.need);
  expect(r.card.next).toBe("No next action could be verified.");
  expect(r.card.evidence).not.toContain(3);
  expect(r.practice?.finding?.next).toBe(r.card.next);
});
