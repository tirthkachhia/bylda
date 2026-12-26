import { expect, it, vi, afterEach } from "vitest";
import { callPAL } from "../../../supabase/functions/_shared/pal/index";
afterEach(() => {
  vi.unstubAllGlobals();
});
it.each([
  [400, "Your credit balance is too low to access the API."],
  [400, "Insufficient credits"],
  [402, "Payment required"],
] as const)("stops before fallback on provider quota errors (%s)", async (status, message) => {
  const mock = vi.fn(async () => new Response(JSON.stringify({ error: { message } }), { status }));
  vi.stubGlobal("fetch", mock);
  await expect(
    callPAL(
      { model: "claude-sonnet-4-6", systemPrompt: "test", userPrompt: "test" },
      { ANTHROPIC_API_KEY: "fixture" },
    ),
  ).rejects.toThrow(/^PAYMENT_REQUIRED$/);
  expect(mock).toHaveBeenCalledTimes(1);
});
it("does not misclassify unrelated 400 responses", async () => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(JSON.stringify({ error: { message: "Invalid schema" } }), { status: 400 }),
  );
  await expect(
    callPAL(
      { singleAttempt: true, systemPrompt: "test", userPrompt: "test" },
      { ANTHROPIC_API_KEY: "fixture" },
    ),
  ).rejects.toThrow(/Anthropic API 400/);
});
