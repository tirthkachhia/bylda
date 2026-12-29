import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { CoachingCall } from "@/lib/coaching/calls";
import { recordingError } from "@/lib/coaching/recording-error";
import { invokeEdge } from "@/lib/invokeEdge";
import { coachingProcessingState } from "../../../../supabase/functions/_shared/coaching/processing-state";
import { useWorkspace } from "../context";
import { Action, Go, Notice } from "../primitives";

export function RecordingRecovery({ call, checking }: { call: CoachingCall; checking: boolean }) {
  const { service } = useWorkspace();
  const { manager, userId, organizationId } = service.context!;
  const qc = useQueryClient();
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState("");
  const { unconfirmed } = coachingProcessingState(call.coaching_stage, call.coaching_updated_at);
  if (
    call.transcript?.trim() ||
    (!unconfirmed && !call.coaching_stage?.includes("failed")) ||
    recordingError(call.coaching_error)?.canReupload === false
  )
    return null;

  // import-call treats any existing transcript row as a receipt, even an empty one.
  if (call.hasTranscriptRecord || !call.audio_path) {
    return (
      <Notice tone="warning">
        {call.hasTranscriptRecord
          ? "The transcript was saved without text."
          : "No uploaded recording is available to retry."}{" "}
        {manager ? (
          <>
            Check the source before importing a replacement as a separate call.{" "}
            <Go area="calls" view="import">
              Import replacement
            </Go>
          </>
        ) : (
          "Ask your manager to check the source."
        )}
      </Notice>
    );
  }
  if (!manager || !call.audio_path.startsWith(`${organizationId}/${userId}/${call.id}.`)) {
    return (
      <Notice>
        Ask the original uploader or your workspace administrator to check the recording.
      </Notice>
    );
  }
  async function retry() {
    if (checking || !consent || sending || queued) return;
    setSending(true);
    setError("");
    try {
      const receipt = await invokeEdge<{
        call_id: string;
        coaching_stage?: string;
        transcript_available?: boolean;
      }>(
        "import-call",
        {
          organization_id: organizationId,
          import_id: call.id,
          rep_id: call.rep_id,
          audio_path: call.audio_path,
          consent,
        },
        { retries: 0 },
      );
      if (
        receipt.call_id === call.id &&
        ["queued", "transcribing"].includes(receipt.coaching_stage ?? "")
      ) {
        setQueued(true);
      } else {
        setError(
          receipt.transcript_available
            ? "A transcript was already saved. Refresh to check the call."
            : "Transcription was not queued. Ask your administrator to check transcription settings.",
        );
      }
    } catch (e) {
      setError(
        recordingError(e instanceof Error ? e.message : null)?.message ||
          "Could not confirm transcription. Refresh the call before retrying.",
      );
    } finally {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["coaching-call", organizationId, call.id] }),
        qc.invalidateQueries({ queryKey: ["v2-calls", organizationId] }),
        qc.invalidateQueries({ queryKey: ["canonical-call-profiles", organizationId] }),
      ]);
      setSending(false);
    }
  }
  if (queued) return <Notice>Transcription requested for this recording.</Notice>;
  return (
    <section className="b2-section" aria-label="Transcription recovery">
      <p>Retry the saved recording on this call without uploading another copy.</p>
      <label className="b2-checkbox">
        <input
          type="checkbox"
          disabled={sending}
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        I have permission to process this recording.
      </label>
      <Action disabled={checking || !consent || sending} onClick={() => void retry()}>
        {sending ? "Requesting transcription…" : "Retry transcription"}
      </Action>
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}
