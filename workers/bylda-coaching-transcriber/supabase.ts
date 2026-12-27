// Supabase access for the transcriber worker: Storage download, PostgREST
// reads/writes with the service-role key, and the internal analyze-call trigger.
// Every function takes an injectable fetch so it can be unit-tested.
import { GEMINI_MODEL } from "../../supabase/functions/_shared/coaching/transcript-schema.ts";
import type { BaseEnv as Env } from "./env.ts";

export const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
const BUCKET = "call-audio";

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

export type TranscriptRow = {
  transcript_text: string;
  speaker_segments: unknown[];
  structured_turns: unknown[];
  structured_meta: Record<string, unknown>;
};

export type DownloadedAudio = {
  body: ReadableStream<Uint8Array> | ArrayBuffer;
  sizeBytes: number;
  contentType: string;
};

function headers(env: Env, extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    ...extra,
  };
}

const jsonHeaders = (env: Env, prefer?: string) =>
  headers(env, { "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) });

/**
 * Streams the recording from the private bucket. Uses content-length for the
 * size Gemini needs up front; falls back to buffering only when it is absent.
 */
export async function downloadAudio(
  env: Env,
  path: string,
  fetchImpl: FetchLike = fetch,
  expectedContentType?: string,
): Promise<DownloadedAudio> {
  const res = await fetchImpl(`${env.SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
    headers: headers(env),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok || !res.body) throw new Error(`Could not download recording (${res.status})`);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_AUDIO_BYTES) throw new Error("Recording exceeds 100 MB");
  // Storage may return application/octet-stream even for a typed upload.
  // The import endpoint validates the queued type against the object extension.
  const contentType =
    expectedContentType || res.headers.get("content-type") || "application/octet-stream";
  if (declared > 0) return { body: res.body, sizeBytes: declared, contentType };
  const buffer = await res.arrayBuffer();
  if (!buffer.byteLength) throw new Error("Recording is empty");
  if (buffer.byteLength > MAX_AUDIO_BYTES) throw new Error("Recording exceeds 100 MB");
  return { body: buffer, sizeBytes: buffer.byteLength, contentType };
}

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

/** One transcript row per call: PATCH if it exists, otherwise POST. Returns the row id. */
export async function upsertTranscript(
  env: Env,
  callId: string,
  organizationId: string,
  row: TranscriptRow,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const existing = await fetchImpl(
    `${env.SUPABASE_URL}/rest/v1/call_transcripts?call_id=eq.${encodeURIComponent(callId)}&select=id&limit=1`,
    { headers: headers(env), signal: AbortSignal.timeout(30_000) },
  );
  if (!existing.ok) throw new Error(`Could not read transcript (${existing.status})`);
  const found = ((await existing.json()) as Array<{ id: string }>)[0];

  const url = found
    ? `${env.SUPABASE_URL}/rest/v1/call_transcripts?id=eq.${encodeURIComponent(found.id)}`
    : `${env.SUPABASE_URL}/rest/v1/call_transcripts`;
  const res = await fetchImpl(url, {
    method: found ? "PATCH" : "POST",
    headers: jsonHeaders(env, "return=representation"),
    body: JSON.stringify(
      found ? row : { call_id: callId, organization_id: organizationId, ...row },
    ),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Could not save transcript (${res.status})`);
  const saved = (await res.json()) as Array<{ id: string }>;
  const id = saved[0]?.id ?? found?.id;
  if (!id) throw new Error("Transcript saved but no id returned");
  return id;
}

/** Gemini 3.8 Flash list prices (USD per 1M tokens), pinned 2026-10-16. */
export const GEMINI_INPUT_USD_PER_M = 0.75;
export const GEMINI_OUTPUT_USD_PER_M = 3.75;

export type GeminiUsageInput = {
  userId: string;
  organizationId: string;
  callId: string;
  status?: "succeeded" | "failed";
  usage: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  durationMs: number;
};

export function geminiCostUsd(usage: GeminiUsageInput["usage"], at = Date.now()): number | null {
  if (
    !Number.isSafeInteger(usage.promptTokenCount) ||
    !Number.isSafeInteger(usage.candidatesTokenCount) ||
    (usage.promptTokenCount ?? 0) <= 0 ||
    (usage.candidatesTokenCount ?? 0) < 0 ||
    !Number.isSafeInteger(usage.thoughtsTokenCount ?? 0) ||
    (usage.thoughtsTokenCount ?? 0) < 0
  )
    return null;
  // https://aistudio.google.com/docs/pricing#gemini-3.8-flash
  const multiplier = at >= Date.UTC(2027, 0, 1) ? 2 : 1;
  const tokensIn = usage.promptTokenCount ?? 0;
  const tokensOut = (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);
  return (
    (multiplier * (tokensIn * GEMINI_INPUT_USD_PER_M + tokensOut * GEMINI_OUTPUT_USD_PER_M)) /
    1_000_000
  );
}

/** One usage_events row per transcription so Gemini spend shows up with every other model call. */
export async function recordGeminiUsage(
  env: Env,
  input: GeminiUsageInput,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  const tokensIn = input.usage.promptTokenCount ?? 0;
  const tokensOut = (input.usage.candidatesTokenCount ?? 0) + (input.usage.thoughtsTokenCount ?? 0);
  const res = await fetchImpl(`${env.SUPABASE_URL}/rest/v1/usage_events`, {
    method: "POST",
    headers: jsonHeaders(env, "return=minimal"),
    body: JSON.stringify({
      user_id: input.userId,
      organization_id: input.organizationId,
      event_type: "call_transcription",
      resource_key: "coaching-transcriber",
      credits_used: 0,
      tokens_in: tokensIn,
      tokens_out: tokensOut,
      model: GEMINI_MODEL,
      duration_ms: input.durationMs,
      status: input.status ?? "succeeded",
      provider_name: "gemini",
      actual_cost_usd: geminiCostUsd(input.usage),
      routing_reason: "coaching_transcriber",
      metadata: { call_id: input.callId },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Could not record usage (${res.status})`);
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
