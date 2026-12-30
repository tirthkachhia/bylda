/** A missing/old heartbeat permits an explicit retry; it never claims the job failed. */
export function coachingProcessingState(
  stage: string | null | undefined,
  updatedAt: string | null | undefined,
  now = Date.now(),
) {
  const processing = ["queued", "transcribing", "transcribed", "scoring", "analyzing"].includes(
    stage ?? "",
  );
  const timestamp = updatedAt ? Date.parse(updatedAt) : NaN;
  const unconfirmed =
    processing && (!Number.isFinite(timestamp) || now - timestamp > 2 * 60 * 60 * 1000);
  return { processing, unconfirmed, canRetry: !processing || unconfirmed };
}

// The initial upload can have a null request ID. It is part of the source
// snapshot, so minting an ID on retry would discard its paid checkpoint.
// The lease RPC independently checks the current transcript, rep and version.
export function analysisRequestId(
  stage: string | undefined,
  requestId: string | null | undefined,
  progress: { completed: boolean } | null,
) {
  if (stage !== "analyzed" && progress?.completed === false) return requestId ?? null;
  if (stage !== "analyzed" && !progress && requestId) return requestId;
  return crypto.randomUUID();
}

// A reviewed screening-only recording has no buyer exchange to score.
// Never infer this disposition from a generic speaker identification error.
export function screeningOnly(stage: unknown, review: unknown) {
  return stage === "failed" && review === "automated_screening_no_buyer";
}
