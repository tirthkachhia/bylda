import { afterEach, it, expect, vi } from "vitest";
import {
  defaultOffer,
  terraOffer,
  jointEnabled,
  flexEnabled,
  mainRoute,
} from "../../../supabase/functions/_shared/coaching/terra-route";
import { inferenceRow } from "../../../supabase/functions/_shared/coaching/analysis-cost";
import { deliverEvidence } from "../../../supabase/functions/_shared/coaching/terra-delivery";
import { pilotModel } from "../../../supabase/functions/_shared/pal/coaching-responses";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
const id = "abcdefab-4444-4444-8888-444444444444";
const options: PALCallOptions = {
  model: pilotModel,
  systemPrompt: "sensitive",
  userPrompt: "sensitive",
  meter: { call: id, stage: "canonical" },
};
afterEach(() => vi.unstubAllGlobals());
it("requires the deployment switch and a valid workspace, preserves explicit disablement", async () => {
  let mode = "off";
  vi.stubGlobal("Deno", {
    env: { get: (key: string) => (key === "BYLDA_COACHING_MODE" ? mode : undefined) },
  });
  expect(jointEnabled(id)).toBe(false);
  mode = "joint-v14";
  expect(jointEnabled(id)).toBe(true);
  expect(flexEnabled(id.replace("a", "b"))).toBe(true);
  expect(mainRoute("*")).toBe(false);
  expect(await terraOffer(null, defaultOffer(id))).toBeTruthy();
  expect(
    await terraOffer({ version: 1, context: { enabled: false } as never }, defaultOffer(id)),
  ).toBeNull();
});
it("keeps provider details and prompts out of usage and separates missing from zero", () => {
  const e = Object.assign(new Error("sensitive"), { usage: { actualCostUsd: 0.001 } });
  expect(inferenceRow(options, undefined, e)).toMatchObject({
    estimated_usd: 0.001,
    state: "rejected",
  });
  expect(JSON.stringify(inferenceRow(options, undefined, e))).not.toContain("sensitive");
  expect(inferenceRow(options, undefined, new Error("network"))).toMatchObject({
    estimated_usd: null,
    state: "failed",
  });
  expect(
    inferenceRow(options, undefined, new Error("Coaching model unavailable (429)"))?.state,
  ).toBe("capacity");
});
it("only retries an explicit capacity rejection on the main route", async () => {
  const ask = vi
    .fn()
    .mockRejectedValueOnce(new Error("Coaching model unavailable (429)"))
    .mockResolvedValueOnce({} as PALResult);
  await deliverEvidence(options, true, ask, true);
  expect(ask.mock.calls.map(([o]) => o.serviceTier)).toEqual(["flex", undefined]);
  ask.mockClear().mockRejectedValueOnce(new Error("timeout"));
  await expect(deliverEvidence(options, true, ask, true)).rejects.toThrow("timeout");
  expect(ask).toHaveBeenCalledTimes(1);
});
