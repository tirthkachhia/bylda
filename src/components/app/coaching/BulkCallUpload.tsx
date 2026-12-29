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
  invoke: (name, body) => supabase.functions.invoke(name, { body }),
};

/**
 * Choose many recordings for the rep selected on the page, confirm permission,
 * then run the existing upload → import-call → analyze-call flow for each file
 * in turn. Progress is browser-local; keep the tab open until every row settles.
 */
export function BulkCallUpload({
  organizationId,
  userId,
  repId,
  repName,
  onImported,
  onBusyChange,
  personal = false,
  embedded = false,
}: {
  organizationId: string;
  userId: string;
  repId: string;
  repName: string;
  onImported: () => void;
  onBusyChange?: (busy: boolean) => void;
  personal?: boolean;
  embedded?: boolean;
}) {
  const active = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [consent, setConsent] = useState(false);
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
    setConsent(false);
    try {
      setItems(await queueRecordings(items, selection));
    } finally {
      setSelecting(false);
      active.current = false;
      onBusyChange?.(false);
    }
  }

  async function start(retryIndex?: number) {
    if (
      active.current ||
      running ||
      selecting ||
      !consent ||
      (retryIndex === undefined && !canStart)
    )
      return;
    active.current = true;
    setRunning(true);
    onBusyChange?.(true);
    try {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (retryIndex !== undefined) {
          if (i !== retryIndex || item.status !== "failed" || !item.importId) continue;
        } else if (item.status !== "queued") continue;
        updateItem(i, { status: "uploading", progress: undefined, message: undefined });
        try {
          const result = await importRecording(
            {
              file: items[i].file,
              startedAt: items[i].startedAt,
              importId: items[i].importId,
              audioUploaded: items[i].audioUploaded,
              onAudioUploaded: () => updateItem(i, { audioUploaded: true }),
              onCallSaved: (callId) => updateItem(i, { callId }),
              organizationId,
              userId,
              repId,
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
      }
    } finally {
      setRunning(false);
      active.current = false;
      onBusyChange?.(false);
    }
    onImported();
  }

  const queued = items.filter((item) => item.status === "queued").length;
  const saved = items.filter((item) => item.callId);
  const completed = items.filter(
    (item) => item.status !== "queued" && item.status !== "uploading" && item.importId,
  ).length;
  const canStart =
    consent &&
    queued > 0 &&
    !running &&
    !selecting &&
    !items.some((item) => item.status === "queued" && item.timeError);

  return (
    <section className={embedded ? "b2-upload" : "page30-glass page30-setup-panel"}>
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
        <span className="font-medium">Drop files or choose below</span>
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
      <div className="mt-4">
        <UploadRows
          items={items}
          onRetry={(index) => void start(index)}
          retryDisabled={running || selecting || !consent}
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
        {queued > 0 && (
          <p className="text-xs">
            Enter the original time ({Intl.DateTimeFormat().resolvedOptions().timeZone}) for
            coaching history and sales results. Leave it blank if unknown.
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
          <Link className="figma-button" to="/app/crm/calls" search={{ view: "status" }}>
            View recording status
          </Link>
        </div>
      )}
      {(queued > 0 ||
        items.some((item) => item.status === "failed" && item.importId) ||
        running) && (
        <label className="my-4 flex items-start gap-2 text-xs">
          <input
            type="checkbox"
            checked={consent}
            disabled={running || selecting}
            onChange={(event) => setConsent(event.target.checked)}
          />
          I have permission to upload and process these files and share them with this workspace.
        </label>
      )}
      <div className="flex items-center gap-3">
        {(running || queued > 0) && (
          <button
            type="button"
            disabled={!canStart}
            onClick={() => void start()}
            className="figma-button page30-primary"
          >
            <Upload className="h-4 w-4" />
            {running ? "Importing…" : `Upload ${queued} ${queued === 1 ? "file" : "files"}`}
          </button>
        )}
        {!running && !selecting && items.length > 0 && (
          <button
            type="button"
            className="text-sm underline"
            onClick={() => {
              setConsent(false);
              setItems([]);
            }}
          >
            Clear list
          </button>
        )}
      </div>
    </section>
  );
}
