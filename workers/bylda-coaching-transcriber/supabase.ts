// Supabase access for the transcriber worker: Storage download, PostgREST
// reads/writes with the service-role key, and the internal analyze-call trigger.
// Every function takes an injectable fetch so it can be unit-tested.
import type { BaseEnv as Env } from "./env.ts";

export type FetchLike = typeof fetch;

export async function transcriptionClaim(
  env: Env,
  body: Record<string, unknown>,
  release = false,
  fetchImpl: FetchLike = fetch,
) {
  const response = await fetchImpl(
    `${env.SUPABASE_URL}/rest/v1/rpc/${release ? "release" : "claim"}_coaching_transcription`,
    {
      method: "POST",
      headers: jsonHeaders(env),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!response.ok) throw new Error(`Transcription reservation failed (${response.status})`);
  if (release) return;
  const result: unknown = await response.json();
  if (!["complete", "saved", "busy", "claimed"].includes(String(result)))
    throw new Error("Invalid transcription reservation");
  return result as "complete" | "saved" | "busy" | "claimed";
}

/** Stored in calls.metadata.coaching_stage. "Coaching ready" is implied by a call_insights row. */
export type CoachingStage =
  | "queued"
  | "transcribing"
  | "scoring"
  | "transcribed"
  | "failed"
  | "analysis_failed";

function headers(env: Env, extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    ...extra,
  };
}

const jsonHeaders = (env: Env, prefer?: string) =>
  headers(env, { "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) });

export async function getCallMetadata(
  env: Env,
  callId: string,
  fetchImpl: FetchLike = fetch,
): Promise<Record<string, unknown>> {
  const res = await fetchImpl(
    `${env.SUPABASE_URL}/rest/v1/calls?id=eq.${encodeURIComponent(callId)}&select=metadata`,
    { headers: headers(env), signal: AbortSignal.timeout(30_000) },
  );
  if (!res.ok) throw new Error(`Could not read call (${res.status})`);
  const rows = (await res.json()) as Array<{ metadata?: Record<string, unknown> | null }>;
  return rows[0]?.metadata ?? {};
}

/** Read-merge-write: PostgREST replaces the whole jsonb column on PATCH. */
export async function setCoachingStage(
  env: Env,
  callId: string,
  stage: CoachingStage,
  extra: Record<string, unknown> = {},
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  const metadata = await getCallMetadata(env, callId, fetchImpl);
  let guard = "";
  if (stage === "analysis_failed") {
    // The analysis owner handles failures after it has claimed the call. A
    // late delivery can mark only an unchanged, still queued transcript.
    if (!["queued", "transcribed"].includes(String(metadata.coaching_stage))) return;
    guard = "&metadata->>coaching_stage=eq." + metadata.coaching_stage;
    for (const key of ["behavior_attempt_id", "behavior_request_id", "coaching_updated_at"]) {
      const value = metadata[key];
      guard +=
        "&metadata->>" +
        key +
        "=" +
        (value == null ? "is.null" : "eq." + encodeURIComponent(String(value)));
    }
  }
  const res = await fetchImpl(
    `${env.SUPABASE_URL}/rest/v1/calls?id=eq.${encodeURIComponent(callId)}${guard}`,
    {
      method: "PATCH",
      headers: jsonHeaders(env, "return=minimal"),
      body: JSON.stringify({
        metadata: {
          ...metadata,
          ...extra,
          coaching_stage: stage,
          coaching_updated_at: new Date().toISOString(),
        },
      }),
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!res.ok) throw new Error(`Could not update call stage (${res.status})`);
}

// Raw audio and the OpenAI credential stay on the storage side of this bridge.
// Receipts are returned only after the validated transcript is durable.
export async function requestTranscript(
  env: Env,
  callId: string,
  delivery: string,
  send: FetchLike = fetch,
): Promise<string | null> {
  try {
    const response = await send(env.SUPABASE_URL + "/functions/v1/coaching-transcribe", {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(350000),
      headers: {
        Authorization: "Bearer " + env.COACHING_WORKER_SECRET,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ call_id: callId, delivery }),
    });
    if (response.ok) {
      const result = (await response.json()) as { saved?: boolean; error?: string };
      if (result.saved === true) return null;
      if (typeof result.error === "string" && result.error) return result.error;
    }
  } catch {
    /* Never include request details or raw provider responses in persisted errors. */
  }
  throw new Error("Transcription interrupted. Retry the saved recording.");
}

/**
 * Asks the coaching-analyze edge function to run analyze-call for this call.
 * analyze-call only trusts the service key injected into the edge runtime, which
 * differs from the legacy key a worker can hold, so the bridge authenticates with
 * the shared COACHING_WORKER_SECRET instead. Never throws: a saved transcript must
 * not be lost to an analysis hiccup.
 */
export async function triggerAnalysis(
  env: Env,
  callId: string,
  fetchImpl: FetchLike = fetch,
  lastAttempt = false,
): Promise<boolean | "processing" | "waiting" | "extracting"> {
  try {
    const res = await fetchImpl(`${env.SUPABASE_URL}/functions/v1/coaching-analyze`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.COACHING_WORKER_SECRET}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ call_id: callId, ...(lastAttempt ? { last_attempt: true } : {}) }),
      signal: AbortSignal.timeout(150_000),
    });
    if ([408, 504, 524].includes(res.status)) return "waiting";
    if (!res.ok) return false;
    const result = (await res.json().catch(() => null)) as {
      ok?: boolean;
      state?: string;
      pending_behavior?: boolean;
      call_id?: string;
    } | null;
    if (result?.call_id !== undefined && result.call_id !== callId) return false;
    if (
      res.status === 202 &&
      result?.ok === true &&
      result.state === "waiting" &&
      result.call_id === callId
    )
      return "waiting";
    if (res.status !== 200) return false;
    if (result?.ok === true && result.state === "processing")
      return result.pending_behavior === true ? "extracting" : "processing";
    return result?.ok === true && (!result.state || result.state === "completed");
  } catch {
    // A transport error cannot establish whether the invocation committed.
    return "waiting";
  }
}

/** One edge invocation per retained source chunk; a queue retry resumes saved chunks. */
export async function triggerCanonicalAnalysis(
  env: Env,
  callId: string,
  fetchImpl: FetchLike = fetch,
): Promise<boolean> {
  try {
    for (let chunk = 0; chunk < 100; chunk++) {
      const response = await fetchImpl(`${env.SUPABASE_URL}/functions/v1/coaching-canonical`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.COACHING_WORKER_SECRET}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ call_id: callId }),
        signal: AbortSignal.timeout(115000),
      });
      if (!response.ok) return false;
      const result = (await response.json()) as { state?: string };
      if (result.state === "completed") return true;
      if (result.state !== "processing") return false;
    }
  } catch {
    /* The queue owns retry; source chunks remain durable. */
  }
  return false;
}
