// One native model attempt per leased delivery. Reserve time for saving the
// checkpoint and returning through the bridge before the worker disconnects.
export const nativeModelBudget = 110_000;
export const bridgeBudget = 135_000;
// At most 99 chunks under the existing 400k transcript cap. Existing
// checkpoints retain their original segmentation when resumed.
export const nativeChunkBudget = 8192;

// A fresh lease obtained after the previous four-minute lease expired may
// otherwise repeat the exact extraction that ran out of time. Never repartition
// saved work. Two adjacent chunks together exceed the budget, so a floor of
// 1/49 of the source size keeps even an uneven split below 100 chunks.
export function extractionBudget(
  lease: { startedAt: string; checkpoint: { budget: number } | null },
  source: unknown[],
  now = Date.now(),
) {
  if (lease.checkpoint) return lease.checkpoint.budget;
  if (!(now - Date.parse(lease.startedAt) >= 240_000)) return nativeChunkBudget;
  return Math.min(nativeChunkBudget, Math.max(4096, Math.ceil(JSON.stringify(source).length / 49)));
}

export class NativeStepTimeout extends Error {
  constructor() {
    super("The analysis step timed out. Saved progress is available for retry.");
  }
}

// A local provider may ignore timeoutMs. Never commit a result from a promise
// that outlived the step, even if the underlying provider later responds.
export async function boundedNativeStep<T>(
  deadline: number,
  invoke: (timeoutMs: number) => Promise<T>,
) {
  const remaining = deadline - Date.now();
  if (remaining < 1000) throw new NativeStepTimeout();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new NativeStepTimeout()), remaining);
      }),
      invoke(remaining),
    ]);
    if (Date.now() >= deadline) throw new NativeStepTimeout();
    return result;
  } catch (error) {
    if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))
      throw new NativeStepTimeout();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

type Result = {
  ok?: boolean;
  state?: string;
  skipped?: string;
  call_id?: string;
  completed_chunks?: number;
  pending_review?: boolean;
  pending_behavior?: boolean;
  objections?: number;
  next_steps?: number;
};

// Do not forward call details, raw provider errors, or partially received JSON.
export async function dispatchAnalysis(
  url: string,
  serviceKey: string,
  callId: string,
  fetcher: typeof fetch = fetch,
  lastAttempt = false,
) {
  const waiting = () =>
    Response.json({ ok: true, state: "waiting", call_id: callId }, { status: 202 });
  const failure = () => Response.json({ error: "Analysis step failed" }, { status: 502 });
  try {
    const response = await fetcher(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + serviceKey,
        apikey: serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        call_id: callId,
        resumable: true,
        ...(lastAttempt ? { last_attempt: true } : {}),
      }),
      signal: AbortSignal.timeout(bridgeBudget),
    });
    if ([408, 504, 524].includes(response.status)) return waiting();
    if (!response.ok && ![409, 503].includes(response.status)) return failure();
    const body = (await response.json()) as Result | null;
    if (
      (response.status === 409 && body?.state === "busy") ||
      (response.status === 503 && body?.state === "retry_step")
    )
      return waiting();
    if (response.status !== 200 || body?.ok !== true || body.call_id !== callId || body.skipped)
      return failure();
    if (
      body.state === "processing" &&
      (!Number.isSafeInteger(body.completed_chunks) ||
        (body.completed_chunks ?? -1) < 0 ||
        typeof body.pending_review !== "boolean" ||
        (!body.pending_review && body.completed_chunks === 0 && body.pending_behavior !== true))
    )
      return failure();
    // Older analyze-call builds omit state only on the final summary response.
    if (
      body.state === undefined &&
      (!Number.isSafeInteger(body.objections) || !Number.isSafeInteger(body.next_steps))
    )
      return failure();
    if (body.state !== undefined && body.state !== "processing" && body.state !== "completed")
      return failure();
    return Response.json({
      ok: true,
      state: body.state ?? "completed",
      call_id: callId,
      ...(body.state === "processing" && body.pending_behavior === true
        ? { pending_behavior: true }
        : {}),
    });
  } catch {
    // A dropped connection does not tell us whether the database committed.
    return waiting();
  }
}
