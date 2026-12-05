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
