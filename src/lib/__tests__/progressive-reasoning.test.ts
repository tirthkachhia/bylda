import { expect, it, vi } from "vitest";
import {
  screenedCoaching,
  verifiedPairs,
  progressiveRevision,
} from "../../../supabase/functions/_shared/coaching/progressive-coach";
import { currentPacket } from "../../../supabase/functions/_shared/coaching/terra-route";
import {
  coachingResponse,
  pilotModel,
  reviewModel,
} from "../../../supabase/functions/_shared/pal/coaching-responses";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
const turns: Evidence[] = [
  "I need to confirm the date.",
  "We can book the room.",
  "That works for me.",
].map((text, turn_id) => ({
  text,
  turn_id,
  speaker: turn_id === 1 ? "rep" : "customer",
  start_s: null,
  end_s: null,
}));
it("accepts a verifiable editorial inflection as a paraphrase and attaches the actual turn", () => {
  const finding = "You said you had 'book[ed] the room,' then asked for more time.";
  expect(screenedCoaching(finding, turns)).toEqual({
    text: "You said you had booked the room, then asked for more time.",
    additional: [1],
  });
  for (const source of [
    turns.slice(0, 1),
    [...turns, turns[1]],
    turns.map((t) => ({ ...t, speaker: "customer" as const })),
  ]) {
    expect(screenedCoaching(finding, source)).toEqual({ text: "", additional: [] });
  }
  for (const bad of [
    "You 'book[not] the room.'",
    "They [agreed].",
    finding + " password",
    finding + " [name]",
  ])
    expect(screenedCoaching(bad, turns).text).toBe("");
});
it("retains explicit negative observations without assuming any missing verdict", () => {
  const base = {
    skill: "L",
    repId: 1,
    buyerId: 0,
    rep: "book the room",
    buyer: "confirm the date",
  };
  expect(verifiedPairs([{ ...base, observed: false }])[0].mark).toBe("L-1/0");
  for (const bad of [
    base,
    { ...base, observed: "false" },
    { ...base, observed: true, mark: "D+1/0" },
    { ...base, observed: true, repId: -1 },
  ]) {
    expect(verifiedPairs([bad])).toEqual([]);
  }
});
it("rejects inconsistent or out-of-range handoff evidence before practice is returned", () => {
  const finding = { evidence: [0, 1, 2], next: "Book Friday", actionEvidence: [1, 2] };
  const practice = { turn: 0, finding };
  const read = (other: unknown) =>
    currentPacket(
      [{ complete: true, terra: { finding, practice: other, revision: progressiveRevision } }],
      turns,
      progressiveRevision,
    );
  expect(read(practice)?.state).toBe("available");
  expect(read({ ...practice, finding: { ...finding, actionEvidence: [0] } })).toBeNull();
  expect(read({ ...practice, finding: { ...finding, next: "Book Sunday" } })).toBeNull();
  finding.actionEvidence.push(3);
  expect(read(practice)).toBeNull();
});
it("only requests low reasoning for opted-in Terra and charges output tokens once", async () => {
  for (const model of [pilotModel, reviewModel]) {
    const send = vi.fn(async (_url: unknown, request?: RequestInit) => {
      const body = JSON.parse(String(request?.body));
      expect(body.reasoning.effort).toBe(model === pilotModel ? "low" : "none");
      expect(body.service_tier).toBe("flex");
      return Response.json({
        status: "completed",
        model,
        service_tier: "default",
        usage: {
          input_tokens: 1000,
          output_tokens: 400,
          output_tokens_details: { reasoning_tokens: 100 },
        },
        output: [{ type: "function_call", name: "test", arguments: "{}" }],
      });
    });
    const r = await coachingResponse(
      {
        reasoningEffort: "low",
        model,
        serviceTier: "flex",
        userPrompt: "Example",
        systemPrompt: "Test",
        tool: { name: "test", parameters: {}, description: "test" },
      },
      "stub",
      send,
    );
    expect(r.serviceTier).toBe("standard");
    expect(r.actualCostUsd).toBeCloseTo(model === pilotModel ? 0.003 : 0.0003, 7);
  }
});
it("pins Standard for interactive calls and refuses GPT-5.4 mini before sending", async () => {
  const options = {
    model: pilotModel,
    userPrompt: "example",
    systemPrompt: "test",
    tool: { name: "test", parameters: {}, description: "test" },
  };
  const send = vi.fn(async (_url: unknown, request?: RequestInit) => {
    expect(JSON.parse(String(request?.body)).service_tier).toBe("default");
    return Response.json({
      model: pilotModel,
      status: "completed",
      service_tier: "default",
      usage: { input_tokens: 100, output_tokens: 30 },
      output: [{ type: "function_call", name: "test", arguments: "{}" }],
    });
  });
  await coachingResponse(options, "stub", send);
  for (const model of ["gpt-5.4-mini", "gpt-5.4-mini-2026-03-17"]) {
    await expect(coachingResponse({ ...options, model }, "stub", send)).rejects.toThrow();
  }
  expect(send).toHaveBeenCalledTimes(1);
});
