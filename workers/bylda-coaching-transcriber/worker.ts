// bylda-coaching-transcriber — Cloudflare Worker + Queue
// POST /enqueue (shared secret) accepts work items; the queue consumer runs each:
//   kind "transcribe": OpenAI transcript → enqueue scoring chunk 0
//   kind "score":      Jev-score one chunk of exchanges → enqueue the next chunk,
//                      or on the last chunk write summary + moments → analyze-call
// Chunking keeps every invocation under Cloudflare's per-invocation subrequest cap.
import type { BaseEnv, MessageBatchLike, QueueLike } from "./env.ts";
import {
  hasSavedTranscript,
  requestTranscript,
  setCoachingStage,
  triggerAnalysis,
  triggerCanonicalAnalysis,
  transcriptionClaim,
  TranscriptReceiptUnknown,
} from "./supabase.ts";
import { scoreChunk, type ScoreChunk } from "./score.ts";

export interface Env extends BaseEnv {
  /** Match the leased analysis pilot. Explicit scoring requests still run. */
  BYLDA_PROGRESSIVE_ORG?: string;
  BYLDA_COACHING_MODE?: string;
  TRANSCRIBE_QUEUE: QueueLike<TranscribeMessage>;
  /** Scoring chunks: seconds each, so they must not queue behind transcriptions. */
  SCORE_QUEUE: QueueLike<TranscribeMessage>;
}

export type MessageKind = "transcribe" | "score" | "analyze" | "canonical";

export type TranscribeMessage = {
  kind?: MessageKind; // defaults to "transcribe"
  call_id: string;
  organization_id: string;
  user_id: string;
  /** Required for "transcribe"; ignored for "score". */
  audio_path: string;
  content_type: string;
  /** Present on continuation messages of a chunked scoring run. */
  chunk?: ScoreChunk;
  /** Internal continuation only, never accepted from enqueue input. */
  progressiveQueued?: boolean;
};

export const MAX_ENQUEUE_ITEMS = 50;
const MAX_ATTEMPTS = 3;
// The queues permit three retries after the initial delivery. Only preparations
// before model work can use the spare attempt. Keep the 90s recovery window.
const PREPARATION_RETRIES = [2, 8, 80];

class PreparationError extends Error {}

async function prepare<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch {
    throw new PreparationError("Could not prepare the saved call for processing. Retry the call.");
  }
}

const UUID = /^[0-9a-f-]{36}$/i;

function progressive(msg: TranscribeMessage, env: Env) {
  if (env.BYLDA_COACHING_MODE === "joint-v14") return true;
  return (
    !!env.BYLDA_PROGRESSIVE_ORG &&
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(env.BYLDA_PROGRESSIVE_ORG) &&
    msg.organization_id === env.BYLDA_PROGRESSIVE_ORG
  );
}
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export function parseEnqueueItems(input: unknown): TranscribeMessage[] | null {
  const items = (input as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ENQUEUE_ITEMS) return null;
  const parsed: TranscribeMessage[] = [];
  for (const raw of items) {
    const item = raw as Partial<TranscribeMessage> | null;
    if (!item) return null;
    const kind: MessageKind =
      item.kind === "score"
        ? "score"
        : item.kind === "analyze"
          ? "analyze"
          : item.kind === "canonical"
            ? "canonical"
            : "transcribe";
    if (
      item.kind !== undefined &&
      item.kind !== "score" &&
      item.kind !== "transcribe" &&
      item.kind !== "analyze" &&
      item.kind !== "canonical"
    )
      return null;
    if (
      typeof item.call_id !== "string" ||
      !UUID.test(item.call_id) ||
      typeof item.organization_id !== "string" ||
      !UUID.test(item.organization_id) ||
      typeof item.user_id !== "string" ||
      !UUID.test(item.user_id)
    )
      return null;
    if (
      kind === "transcribe" &&
      (typeof item.audio_path !== "string" ||
        !item.audio_path ||
        item.audio_path.includes("..") ||
        typeof item.content_type !== "string" ||
        !item.content_type)
    )
      return null;
    parsed.push({
      kind,
      call_id: item.call_id,
      organization_id: item.organization_id,
      user_id: item.user_id,
      audio_path: typeof item.audio_path === "string" ? item.audio_path : "",
      content_type: typeof item.content_type === "string" ? item.content_type : "",
    });
  }
  return parsed;
}

async function handleEnqueue(request: Request, env: Env): Promise<Response> {
  const supplied = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!env.COACHING_WORKER_SECRET || !safeEqual(supplied, env.COACHING_WORKER_SECRET))
    return json({ error: "Unauthorized" }, 401);
  const body = await request.json().catch(() => null);
  const items = parseEnqueueItems(body);
  if (!items) return json({ error: "Provide 1-50 valid items" }, 400);
  // Scoring and transcription have very different durations; keep them on separate queues.
  const transcribe = items.filter((item) => item.kind === "transcribe");
  const score = items.filter(
    (item) => item.kind === "score" || item.kind === "analyze" || item.kind === "canonical",
  );
  for (const item of items.filter((item) => item.kind === "analyze" || item.kind === "score"))
    if (
      !progressive(item, env) &&
      !score.some((queued) => queued.kind === "canonical" && queued.call_id === item.call_id)
    )
      score.push({ ...item, kind: "canonical" });
  if (transcribe.length)
    await env.TRANSCRIBE_QUEUE.sendBatch(transcribe.map((item) => ({ body: item })));
  if (score.length) await env.SCORE_QUEUE.sendBatch(score.map((item) => ({ body: item })));
  return json({ queued: items.length });
}

/** Hand a call to the scoring pipeline (chunk 0). */
async function enqueueScoring(msg: TranscribeMessage, env: Env): Promise<void> {
  // Main audio jobs still need exchange scores. The bridge alone starts canonical
  // review after analysis commits. Only the older workspace pilot defers scoring.
  if (progressive(msg, env)) {
    await env.SCORE_QUEUE.sendBatch([
      {
        body: {
          ...msg,
          kind: env.BYLDA_COACHING_MODE === "joint-v14" ? "score" : "analyze",
          audio_path: "",
          content_type: "",
          chunk: undefined,
        },
      },
    ]);
    return;
  }
  await env.SCORE_QUEUE.sendBatch([
    {
      body: {
        kind: "score",
        call_id: msg.call_id,
        organization_id: msg.organization_id,
        user_id: msg.user_id,
        audio_path: "",
        content_type: "",
      },
    },
    { body: { ...msg, kind: "canonical", audio_path: "", content_type: "", chunk: undefined } },
  ]);
}

/** One scoring chunk; enqueues the next or finishes with analysis. Scoring problems never block analysis. */
async function processScoreMessage(msg: TranscribeMessage, env: Env): Promise<void> {
  if (!msg.chunk)
    await prepare(() => setCoachingStage(env, msg.call_id, "scoring", { scoring_error: null }));
  let outcome: Awaited<ReturnType<typeof scoreChunk>>;
  try {
    outcome = await scoreChunk(env, msg.call_id, msg.chunk);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    console.error("[transcriber] scoring", msg.call_id, `chunk from ${msg.chunk?.from ?? 0}`, text);
    await setCoachingStage(env, msg.call_id, "transcribed", { scoring_error: text }).catch(
      () => undefined,
    );
    await env.SCORE_QUEUE.sendBatch([{ body: { ...msg, kind: "analyze", chunk: undefined } }]);
    return;
  }
  if (outcome.status === "next") {
    await env.SCORE_QUEUE.sendBatch([{ body: { ...msg, chunk: outcome.chunk } }]);
    return;
  }
  if (outcome.status === "skipped")
    console.error("[transcriber] scoring skipped", msg.call_id, outcome.reason);
  else
    console.log(
      "[transcriber] scored",
      msg.call_id,
      `${outcome.scoredCount}/${outcome.exchangeCount} exchanges`,
      `value=${outcome.coachingValue}`,
      `quality=${outcome.qualityScore}`,
      `$${outcome.costUsd.toFixed(4)}`,
    );
  await setCoachingStage(env, msg.call_id, "transcribed", {
    scoring_error: outcome.status === "skipped" ? outcome.reason : null,
  });
  await env.SCORE_QUEUE.sendBatch([{ body: { ...msg, kind: "analyze", chunk: undefined } }]);
}

class AnalysisContinuationError extends Error {}

/** Full pipeline for one message. Throws on transient errors; returns "failed" on permanent ones. */
export async function processMessage(
  msg: TranscribeMessage,
  env: Env,
  deliveryId: string = crypto.randomUUID(),
  lastAttempt = false,
): Promise<"done" | "failed" | "waiting"> {
  if (msg.kind === "canonical") {
    if (!(await triggerCanonicalAnalysis(env, msg.call_id)))
      throw new Error("Canonical saved-transcript analysis did not complete");
    return "done";
  }
  if (msg.kind === "analyze") {
    const outcome = lastAttempt
      ? await triggerAnalysis(env, msg.call_id, fetch, true)
      : await triggerAnalysis(env, msg.call_id);
    if (outcome === "waiting") return "waiting";
    if (!outcome) throw new Error("Saved-transcript analysis did not complete");
    // Continue only after the current checkpoint is durable. Each delivery gets
    // its own request budget, and queue failures retry the retained checkpoint.
    const startCoach =
      env.BYLDA_COACHING_MODE !== "joint-v14" &&
      outcome !== "extracting" &&
      progressive(msg, env) &&
      !msg.progressiveQueued;
    if (outcome === "processing" || outcome === "extracting" || startCoach) {
      try {
        const jobs: { body: TranscribeMessage }[] = [];
        if (startCoach) jobs.push({ body: { ...msg, kind: "canonical" } });
        if (outcome === "processing" || outcome === "extracting")
          jobs.push({ body: startCoach ? { ...msg, progressiveQueued: true } : msg });
        await env.SCORE_QUEUE.sendBatch(jobs);
      } catch (error) {
        throw new AnalysisContinuationError(
          error instanceof Error ? error.message : "Queue unavailable",
        );
      }
    }
    return "done";
  }
  if (msg.kind === "score") {
    await processScoreMessage(msg, env);
    return "done";
  }
  const state = await prepare(() =>
    transcriptionClaim(env, {
      p_call: msg.call_id,
      p_org: msg.organization_id,
      p_user: msg.user_id,
      p_path: msg.audio_path,
      p_delivery: deliveryId,
    }),
  );
  if (state === "busy") return "done";
  let release = true;
  try {
    // Also release an earlier delivery lease after recovering a lost receipt.
    // The release RPC is conditional on the exact delivery ID.
    if (state === "complete") return "done";
    if (state === "saved") {
      await enqueueScoring(msg, env);
      return "done";
    }
    return await transcribeRecording(msg, env, deliveryId);
  } catch (error) {
    // The same queue ID can reclaim a reservation. Keep competing deliveries
    // out while waiting for an uncertain response to become a durable transcript.
    if (error instanceof TranscriptReceiptUnknown && !lastAttempt) release = false;
    throw error;
  } finally {
    if (release)
      await transcriptionClaim(env, { p_call: msg.call_id, p_delivery: deliveryId }, true).catch(
        (error) => console.error("[transcriber] release reservation", String(error)),
      );
  }
}

async function transcribeRecording(
  msg: TranscribeMessage,
  env: Env,
  delivery: string,
): Promise<"done" | "failed"> {
  await prepare(() => setCoachingStage(env, msg.call_id, "transcribing", { coaching_error: null }));
  const failure = await requestTranscript(env, msg.call_id, delivery).catch(async (error) => {
    if (
      error instanceof TranscriptReceiptUnknown &&
      (await hasSavedTranscript(env, msg.call_id, msg.organization_id))
    )
      return null;
    throw error;
  });
  if (failure) {
    await setCoachingStage(env, msg.call_id, "failed", {
      coaching_error: failure,
      transcription_status: "failed",
    });
    return "failed";
  }
  await setCoachingStage(env, msg.call_id, "scoring", { transcription_status: "completed" });
  await enqueueScoring(msg, env);
  return "done";
}

export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const response = await fetch(`${env.SUPABASE_URL}/functions/v1/coaching-scheduled-reports`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.COACHING_WORKER_SECRET}` },
      signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) throw new Error(`Scheduled reports failed (${response.status})`);
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === "GET" && pathname === "/health") return json({ ok: true });
    if (request.method === "POST" && pathname === "/enqueue") return handleEnqueue(request, env);
    return json({ error: "Not found" }, 404);
  },

  async queue(batch: MessageBatchLike<TranscribeMessage>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      const msg = message.body;
      const started = Date.now();
      const sent =
        "timestamp" in message && message.timestamp instanceof Date
          ? message.timestamp.getTime()
          : NaN;
      let result = "failed";
      let delaySeconds = 0;
      try {
        const outcome = await processMessage(
          msg,
          env,
          message.id,
          message.attempts >= MAX_ATTEMPTS,
        );
        result = outcome;
        if (outcome === "waiting") {
          // Native leases expire after four minutes. Retry this delivery instead
          // of starting a second chain. Queue retry limits and the DLQ still apply.
          delaySeconds = 245;
        } else message.ack();
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        const exhausted = message.attempts >= MAX_ATTEMPTS;
        console.error("[transcriber]", msg.call_id, `attempt ${message.attempts}`, text);
        if (error instanceof AnalysisContinuationError) {
          // A checkpoint exists. Even at exhaustion retain the message for the
          // queue's dead-letter handling instead of silently losing the next step.
          delaySeconds = 30 * message.attempts;
          result = "continuation_retry";
        } else if (
          error instanceof PreparationError &&
          message.attempts <= PREPARATION_RETRIES.length
        ) {
          delaySeconds = PREPARATION_RETRIES[message.attempts - 1];
          result = "preparation_retry";
        } else if (exhausted) {
          if (msg.kind !== "canonical")
            await setCoachingStage(
              env,
              msg.call_id,
              msg.kind === "analyze" ? "analysis_failed" : "failed",
              {
                coaching_error: text,
                ...((!msg.kind || msg.kind === "transcribe") &&
                (error instanceof PreparationError || error instanceof TranscriptReceiptUnknown)
                  ? { transcription_status: "failed" }
                  : {}),
              },
            ).catch(() => undefined);
          message.ack();
        } else {
          const uncertain =
            (msg.kind === "transcribe" || !msg.kind) && error instanceof TranscriptReceiptUnknown;
          delaySeconds = uncertain
            ? Math.max(error.delaySeconds, 30 * message.attempts)
            : 30 * message.attempts;
          result = uncertain ? "receipt_pending" : "retry";
        }
      }
      if (delaySeconds) message.retry({ delaySeconds });
      console.info({
        event: "coaching_queue_delivery",
        kind: msg.kind ?? "transcribe",
        attempt: message.attempts,
        age_ms: Number.isFinite(sent) ? Math.max(0, started - sent) : null,
        work_ms: Date.now() - started,
        result,
        delay_seconds: delaySeconds,
      });
    }
  },
};
