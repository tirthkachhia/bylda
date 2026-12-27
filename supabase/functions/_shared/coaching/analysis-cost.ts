/** One event per billed model invocation, including retries. No source content. */
export function logAnalysisCost(
  callId: string,
  pass: string,
  result: {
    model: string;
    tokensIn: number;
    tokensOut: number;
    actualCostUsd: number;
    serviceTier?: string;
  },
) {
  console.info(
    JSON.stringify({
      event: "analysis_cost",
      call_id: callId,
      pass,
      tier: result.serviceTier,
      model: result.model,
      input_tokens: result.tokensIn,
      output_tokens: result.tokensOut,
      estimated_usd: result.actualCostUsd,
    }),
  );
}

import type { PALCallOptions, PALResult } from "../pal/types.ts";

export function inferenceRow(o: PALCallOptions, result?: PALResult, error?: unknown) {
  if (!o.meter) return null;
  const failed = error instanceof Error ? error : null;
  const usage = result ?? (failed as (Error & { usage?: Partial<PALResult> }) | null)?.usage;
  return {
    call_id: o.meter.call,
    stage: o.meter.stage,
    model: o.model,
    tier: usage?.serviceTier ?? (o.serviceTier === "flex" ? "flex" : "standard"),
    pass: o.tool?.name?.slice(0, 80) ?? "unknown",
    input_tokens: usage?.tokensIn ?? null,
    output_tokens: usage?.tokensOut ?? null,
    estimated_usd: usage?.actualCostUsd ?? null,
    state: result
      ? "ok"
      : failed?.message === "Coaching model unavailable (429)"
        ? "capacity"
        : usage
          ? "rejected"
          : failed && ["AbortError", "TimeoutError"].includes(failed.name)
            ? "timeout"
            : "failed",
  };
}

// Best effort, no prompts, completions, provider messages or user identifiers.
export function recordInference(o: PALCallOptions, result?: PALResult, error?: unknown) {
  const row = inferenceRow(o, result, error);
  if (!row || typeof Deno === "undefined") return;
  const url = Deno.env.get("SUPABASE_URL"),
    key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return;
  const pending = fetch(url + "/rest/v1/coaching_inference_events", {
    method: "POST",
    redirect: "error",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(row),
    signal: AbortSignal.timeout(4500),
  })
    .then((r) => {
      if (!r.ok) throw Error("storage");
    })
    .catch(() => console.error(JSON.stringify({ event: "coaching_meter_failed", ...row })));
  (
    globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }
  ).EdgeRuntime?.waitUntil(pending);
}
