import { expect, it } from "vitest";
import {
  coachingResponse,
  reviewModel,
} from "../../../supabase/functions/_shared/pal/coaching-responses";
import { completeInsightsPrefix } from "../../../supabase/functions/_shared/pal/complete-insights";

const parameters = { properties: { insights: { required: ["summary", "coaching"] } } };
const insights = {
  summary: 'Asked about } and "fees" and a \\ sign.',
  coaching: { items: [{ label: "{}" }] },
};
const raw =
  '{"insights":' +
  JSON.stringify(insights) +
  ',"context":{"objective":"review"},"events":[{"turn":2,"},{"' +
  " \t\n".repeat(300);
const run = (name: string, status: string, args = raw, reason = "max_output_tokens") =>
  coachingResponse(
    {
      systemPrompt: "Test",
      userPrompt: "Test",
      model: reviewModel,
      maxTokens: 8000,
      tool: { name, description: "test", parameters },
    },
    "fake",
    async () =>
      Response.json({
        status,
        incomplete_details: { reason },
        model: reviewModel,
        usage: { input_tokens: 100, output_tokens: 8000 },
        output: [{ type: "function_call", name, arguments: args }],
      }),
  );

it("recovers only a closed insights object from a token-limited shared response and charges full usage", async () => {
  const response = await run("analyze_once", "incomplete");
  expect(response.toolResult).toEqual({ insights });
  expect(response.tokensOut).toBe(8000);
  expect(response.actualCostUsd).toBeCloseTo(0.00401, 8);
});
it.each([
  '{"insights":{"summary":"cut',
  '{"insights":{"summary":"ok"},"events":[',
  '{"insights":{"summary":"ok","coaching":null},"events":[',
  '{"insights":{"summary":"ok","coaching":{}},"unknown":[',
  '{"insights":{"summary":" ","coaching":{}},"events":[',
  '{"events":[],"insights":{"summary":"ok","coaching":{}},"context":',
  '{"insights":{"summary":"ok","coaching":{}} trailing',
  '{"insights":{"summary":"ok","coaching":bad},"events":[',
])("does not repair or guess broken fields %s", (s) =>
  expect(completeInsightsPrefix(s, parameters)).toBeUndefined(),
);
it("cannot recover a filtered output, a malformed completed response or a different tool", async () => {
  for (const p of [
    run("analyze_once", "incomplete", raw, "content_filter"),
    run("analyze_once", "completed"),
    run("coach_exchange", "incomplete"),
    run("analyze_once", "incomplete", raw.slice(0, 80)),
  ]) {
    await expect(p).rejects.toMatchObject({ usage: { tokensOut: 8000 } });
  }
});
