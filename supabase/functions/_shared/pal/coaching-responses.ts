import { completeInsightsPrefix } from "./complete-insights.ts";
import type { PALCallOptions, PALResult } from "./types.ts";

// Scope the paid pilot to one explicitly configured organization. A missing
// configuration never moves another tenant to a different processor.
export const pilotModel = "gpt-6.1-terra";
export const reviewModel = "gpt-6-luna";
export function pilotEnabled(org: unknown, configured?: string) {
  return (
    typeof org === "string" &&
    !!configured &&
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(configured) &&
    configured === org
  );
}

export async function coachingResponse(
  options: PALCallOptions,
  key: string,
  send: typeof fetch = fetch,
): Promise<PALResult> {
  const { model, systemPrompt, userPrompt, tool } = options;
  if (
    !key ||
    (model !== pilotModel && model !== reviewModel) ||
    !tool ||
    !userPrompt ||
    options.messages
  )
    throw new Error("Invalid coaching pilot request");
  const start = Date.now();
  const response = await send("https://api.openai.com/v1/responses", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(options.timeoutMs ?? 60000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      store: false,
      // Explicit standard pricing even if an administrator changes the project default.
      service_tier: options.serviceTier === "flex" ? "flex" : "default",
      reasoning: {
        effort: model === pilotModel && options.reasoningEffort === "low" ? "low" : "none",
      },
      instructions: systemPrompt,
      input: userPrompt,
      tools: [{ type: "function", ...tool, strict: options.strictTool === true }],
      tool_choice: { type: "function", name: tool.name },
      parallel_tool_calls: false,
      max_output_tokens: options.maxTokens ?? 1000,
    }),
  });
  if (!response.ok) throw new Error("Coaching model unavailable (" + response.status + ")");
  const data = await response.json().catch(() => null);
  const usage = data?.usage;
  const tokensIn = usage?.input_tokens,
    tokensOut = usage?.output_tokens,
    cached = usage?.input_tokens_details?.cached_tokens ?? 0,
    written = usage?.input_tokens_details?.cache_write_tokens ?? 0;
  if (
    ![tokensIn, tokensOut, cached, written].every((v) => Number.isSafeInteger(v) && v >= 0) ||
    cached + written > tokensIn ||
    data?.model !== model
  )
    throw new Error("Unexpected coaching model or usage");
  // Standard short-context rates per million tokens. Charge cache writes separately.
  const [input, read, output] = model === reviewModel ? [0.1, 0.01, 0.5] : [1, 0.05, 5];
  // Bill the tier returned by the provider, never the requested discount.
  const tier = data?.service_tier === "flex" ? "flex" : "standard";
  const actualCostUsd =
    ((tier === "flex" ? 0.5 : 1) *
      (input * (tokensIn - cached - written) +
        read * cached +
        input * 1.25 * written +
        output * tokensOut)) /
    1e6;
  const calls = Array.isArray(data.output)
    ? data.output.filter((v: { type?: string }) => v?.type === "function_call")
    : [];
  let toolResult;
  if (
    data.status === "completed" &&
    calls.length === 1 &&
    calls[0].name === tool.name &&
    typeof calls[0].arguments === "string"
  ) {
    try {
      toolResult = JSON.parse(calls[0].arguments);
    } catch {
      /* never echo provider data */
    }
  }
  // The progressive step persists the finished insights and requests only
  // missing behavior evidence on its next lease. No partial verdicts survive.
  if (
    data.status === "incomplete" &&
    model === reviewModel &&
    tool.name === "analyze_once" &&
    tokensOut === options.maxTokens &&
    calls.length === 1 &&
    calls[0].name === tool.name &&
    typeof calls[0].arguments === "string" &&
    (data.incomplete_details?.reason === "max_output_tokens" ||
      (data.incomplete_details == null && /\s{1024}$/.test(calls[0].arguments)))
  ) {
    toolResult = completeInsightsPrefix(calls[0].arguments, tool.parameters);
    if (toolResult)
      console.info(
        JSON.stringify({
          event: "coaching_saved_partial_insights",
          model,
          tokensOut,
          actualCostUsd,
        }),
      );
  }
  if (!toolResult || typeof toolResult !== "object" || Array.isArray(toolResult)) {
    console.warn(
      JSON.stringify({
        event: "coaching_rejected_response",
        model,
        tokensIn,
        tokensOut,
        actualCostUsd,
      }),
    );
    throw Object.assign(new Error("Incomplete coaching model response"), {
      usage: { tokensIn, tokensOut, actualCostUsd, serviceTier: tier },
    });
  }
  return {
    model,
    toolResult,
    content: "",
    provider: "openai",
    serviceTier: tier,
    latencyMs: Date.now() - start,
    tokensIn,
    tokensOut,
    actualCostUsd,
    credits: Math.max(1, Math.ceil((tokensIn + tokensOut * 2) / 1000)),
  };
}
