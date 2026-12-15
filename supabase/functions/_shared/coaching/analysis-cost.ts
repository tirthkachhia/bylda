/** One event per billed model invocation, including retries. No source content. */
export function logAnalysisCost(
  callId: string,
  pass: string,
  result: { model: string; tokensIn: number; tokensOut: number; actualCostUsd: number },
) {
  console.info(
    JSON.stringify({
      event: "analysis_cost",
      call_id: callId,
      pass,
      model: result.model,
      input_tokens: result.tokensIn,
      output_tokens: result.tokensOut,
      estimated_usd: result.actualCostUsd,
    }),
  );
}
