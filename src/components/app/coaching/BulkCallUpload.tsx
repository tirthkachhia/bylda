import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  callTimeError,
  importRecording,
  queueRecordings,
  type ImportDeps,
} from "@/lib/coaching/import-one";
import type { UploadItem } from "@/lib/coaching/types";
import { UploadRows } from "./UploadRows";
import { uploadCallAudio } from "@/lib/coaching/upload-audio";

const deps: ImportDeps = {
  upload: uploadCallAudio,
  invoke: (name, body) => supabase.functions.invoke(name, { body, timeout: 90000 }),
};

// Keep two transfers moving, but only decode one large recording at a time.
async function transferBatch(
  rows: UploadItem[],
  indices: number[],
  transfer: (index: number) => Promise<void>,
) {
  let compressing = false;
  const large = (i: number) => !rows[i].audioUploaded && rows[i].file.size > 25_000_000;
  async function work() {
    while (indices.length) {
      const next = indices.findIndex((i) => !compressing || !large(i));
      if (next < 0) return;
      const [index] = indices.splice(next, 1);
      if (large(index)) compressing = true;
      try {
        await transfer(index);
      } finally {
        if (large(index)) compressing = false;
      }
    }
  }
  await Promise.all([work(), work()]);
}

export function BulkCallUpload({
  organizationId,
  userId,
  repId,
  repName,
  onImported,
  onViewCalls,
  representatives,
  onBusyChange,
  personal = false,
  embedded = false,
}: {
  organizationId: string;
  userId: string;
  repId: string;
  repName: string;
  onImported: () => void;
  onViewCalls?: () => void;
  representatives?: readonly { id: string; name: string }[];
  onBusyChange?: (busy: boolean) => void;
  personal?: boolean;
  embedded?: boolean;
}) {
  const active = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [consentFor, setConsentFor] = useState<string | null>(null);
  const consent = !!repId && consentFor === repId;
  const [skipped, setSkipped] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const updateItem = (index: number, patch: Partial<UploadItem>) =>
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  async function choose(files: FileList | null) {
    if (active.current || running || selecting || !files?.length) return;
    const selection = Array.from(files);
    if (fileInput.current) fileInput.current.value = "";
    active.current = true;
    setSelecting(true);
    onBusyChange?.(true);
    setConsentFor(null);
    try {
      const duplicates: string[] = [];
      setItems(
        await queueRecordings(
          items,
          selection,
          embedded ? (name) => duplicates.push(name) : undefined,
        ),
      );
      setSkipped(duplicates);
    } finally {
      setSelecting(false);
      active.current = false;
      onBusyChange?.(false);
    }
  }

  const queued = items.filter((item) => item.status === "queued");
  const ready = queued.filter((item) => !item.timeError).length;
  const failed = items.filter((item) => item.status === "failed" && item.importId).length;
  const canStart = consent && !running && !selecting;

  async function start(retry?: number | "failed") {
    if (active.current || !canStart) return;
    const indices = items.flatMap((item, i) => {
      const eligible =
        retry === undefined
          ? item.status === "queued" && !item.timeError
          : item.status === "failed" && item.importId && (retry === "failed" || retry === i);
      return eligible ? [i] : [];
    });
    if (!indices.length) return;
    active.current = true;
    setRunning(true);
    onBusyChange?.(true);
    try {
      await transferBatch(items, indices, async (i) => {
        const item = items[i];
        // Retrying a lost receipt must preserve the original assignment.
        const assigned = item.assignedRepId || repId;
        updateItem(i, {
          assignedRepId: assigned,
          attempted: true,
          status: "uploading",
          progress: undefined,
          message: undefined,
        });
        try {
          const result = await importRecording(
            {
              file: item.file,
              startedAt: item.startedAt,
              importId: item.importId,
              audioUploaded: item.audioUploaded,
              onAudioUploaded: () => updateItem(i, { audioUploaded: true }),
              onCallSaved: (callId) => updateItem(i, { callId }),
              organizationId,
              userId,
              repId: assigned,
              onProgress: (uploaded, total) => {
                if (total > 0) updateItem(i, { progress: Math.min(1, uploaded / total) });
              },
            },
            deps,
          );
          updateItem(i, {
            status: result.status === "queued" ? "queued_transcription" : result.status,
            callId: result.callId,
          });
        } catch (error) {
          updateItem(i, {
            status: "failed",
            message: error instanceof Error ? error.message : "Import failed",
          });
        }
      });
    } finally {
      setRunning(false);
      active.current = false;
      onBusyChange?.(false);
    }
    onImported();
  }

  const saved = items.filter((item) => item.callId);
  const completed = items.filter(
    (item) => item.status !== "queued" && item.status !== "uploading" && item.importId,
  ).length;
  return (
    <section
      data-has-files={items.length > 0}
      className={embedded ? "b2-upload" : "page30-glass page30-setup-panel"}
    >
      <div>
        {!embedded && <h2>{personal ? "Add your calls" : `Upload calls for ${repName}`}</h2>}
        {!embedded && (
          <p className="mt-1 text-xs text-neutral-500">
            Upload one recording or TXT transcript per call to avoid duplicates.
          </p>
        )}
        {import.meta.env.VITE_AUDIO_TRANSCRIPTION_VERIFIED !== "true" && (
          <p className="mt-3 rounded-lg border border-by-border-control p-3 text-sm" role="note">
            <strong>Audio transcription is having issues.</strong> Use TXT to skip it. Check
            existing uploads before retrying.
          </p>
        )}
      </div>
      <label
        className={`mt-5 flex min-h-40 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center text-[13px] ${dragActive ? "border-by-text-primary bg-by-surface-sidebar" : "border-by-border-control bg-by-surface-hover"}`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!running && !selecting) setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);
          void choose(event.dataTransfer.files);
        }}
      >
        <Upload size={24} className="text-by-text-secondary" />
        <span className="font-medium">
          {items.length ? "Add more files" : "Drop files or choose multiple calls below"}
        </span>
        <span className="text-xs text-by-text-tertiary">
          MP3, MP4, M4A, WAV, WebM, OGG or FLAC · 100 MB each
          <br />
          Files over 25 MB are compressed to MP3 on this device before upload.
          <br />
          TXT · UTF-8 · up to 100,000 characters
        </span>
        <input
          ref={fileInput}
          className="max-w-full text-xs"
          aria-label="Choose call recordings"
          type="file"
          multiple
          disabled={running || selecting}
          accept=".mp3,.mp4,.m4a,.wav,.webm,.ogg,.flac,.txt"
          onChange={(event) => void choose(event.target.files)}
        />
      </label>
      {!items.length && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-medium">How to format a TXT transcript</summary>
          <p className="mt-2">
            Put each speaker on a new line. Use Rep: and Buyer: to show who said what.
          </p>
          <p className="mt-2">
            Rep: What takes the most time today?
            <br />
            Buyer: We enter every order twice.
          </p>
        </details>
      )}
      <div className="upload-queue">
        <UploadRows
          representatives={representatives}
          defaultRep={repName}
          onAssign={
            running || selecting
              ? undefined
              : (index, assignedRepId) => {
                  setConsentFor(null);
                  updateItem(index, { assignedRepId });
                }
          }
          items={items}
          onRetry={(index) => void start(index)}
          retryDisabled={!canStart}
          onRemove={
            running || selecting
              ? undefined
              : (index) => setItems((prev) => prev.filter((_, i) => i !== index))
          }
          onTime={
            running || selecting
              ? undefined
              : (index, startedAt, incomplete) =>
                  updateItem(index, {
                    startedAt,
                    timeError: incomplete
                      ? "Complete the call time or clear the field."
                      : callTimeError(startedAt),
                  })
          }
        />
        {queued.length > ready && (
          <p role="alert" className="text-xs">
            Files with invalid times will stay here. Correct or clear their times to upload them.
          </p>
        )}
        {queued.length > 0 && !running && (
          <p className="text-xs">
            Times are optional ({Intl.DateTimeFormat().resolvedOptions().timeZone}).
          </p>
        )}
        {skipped.length > 0 && (
          <p role="status" className="text-xs">
            Already in this batch, skipped {skipped.length}{" "}
            {skipped.length === 1 ? "copy" : "copies"} ({skipped[0]}
            {skipped.length > 1 ? "…" : ""}).
          </p>
        )}
        {selecting && <p role="status">Checking selected files…</p>}
        {running && (
          <p role="status" className="text-xs">
            Keep this tab open. {completed} of {items.filter((item) => item.importId).length} files
            checked.
          </p>
        )}
        {items.some((item) => item.status === "failed" && !item.importId) && (
          <p className="text-xs">
            Invalid files are skipped. Remove them or choose corrected copies.
          </p>
        )}
        {items.some((item) => item.status === "failed" && item.importId) && (
          <p className="text-xs">
            Retry keeps the same call and reuses uploaded audio. Clear the list to start a separate
            import.
          </p>
        )}
      </div>
      {!running && saved.length > 0 && (
        <div role="status" className="page30-status-card">
          <strong>
            {saved.length} {saved.length === 1 ? "call" : "calls"} saved
          </strong>
          {saved.some(
            (item) => item.status === "queued_transcription" || item.status === "queued_analysis",
          ) && (
            <p className="text-xs">
              Processing continues in the background. Check Calls for updates.
            </p>
          )}
          {items
            .filter((item) => item.callId && item.status !== "saved_no_transcript")
            .map((item) => (
              <Link
                className="figma-button"
                key={item.callId}
                viewTransition={false}
                to="/app/v2"
                search={{ area: "call", id: item.callId, view: "review" }}
              >
                {items.length === 1 ? "Open call review" : "Review " + item.file.name}
              </Link>
            ))}
          {onViewCalls ? (
            <button type="button" className="figma-button" onClick={onViewCalls}>
              View calls
            </button>
          ) : (
            <Link className="figma-button" to="/app/crm/calls" search={{ view: "status" }}>
              View recording status
            </Link>
          )}
        </div>
      )}
      {items.length > 0 && (
        <div className="upload-actions">
          {(queued.length > 0 || failed > 0 || running) && (
            <label className="my-4 flex items-start gap-2 text-xs">
              <input
                type="checkbox"
                checked={consent}
                disabled={running || selecting}
                onChange={(event) => setConsentFor(event.target.checked ? repId : null)}
              />
              I have permission to upload and process these files and share them with this
              workspace.
            </label>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {(running || queued.length > 0) && (
              <button
                type="button"
                disabled={!canStart || !ready}
                onClick={() => void start()}
                className="figma-button page30-primary"
              >
                <Upload className="h-4 w-4" />
                {running ? "Importing…" : `Upload ${ready} ${ready === 1 ? "file" : "files"}`}
              </button>
            )}
            {!running && failed > 0 && (
              <button
                type="button"
                className="figma-button"
                disabled={!canStart}
                onClick={() => void start("failed")}
              >
                Retry failed ({failed})
              </button>
            )}
            {!running && !selecting && (
              <button
                type="button"
                className="text-sm underline"
                onClick={() => {
                  setConsentFor(null);
                  setItems([]);
                  setSkipped([]);
                }}
              >
                Clear list
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
