import type { UploadItem, UploadStatus } from "@/lib/coaching/types";

const LABEL: Record<UploadStatus, string> = {
  queued: "Ready to upload",
  uploading: "Saving call…",
  queued_analysis: "Saved · analysis queued",
  queued_transcription: "Saved · transcription queued",
  analyzed: "Coaching ready",
  saved_no_transcript: "Saved, transcript unavailable",
  failed: "Failed",
};

function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + " KB";
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function UploadRows({
  items,
  representatives,
  onAssign,
  defaultRep,
  onTime,
  onRetry,
  onRemove,
  retryDisabled,
}: {
  items: UploadItem[];
  defaultRep: string;
  representatives?: readonly { id: string; name: string }[];
  onAssign?: (index: number, repId: string) => void;
  onRetry: (index: number) => void;
  retryDisabled: boolean;
  onTime?: (index: number, value: string, incomplete: boolean) => void;
  onRemove?: (index: number) => void;
}) {
  if (!items.length) return null;
  const seen = new Set<string>();
  return (
    <ul
      aria-label="Selected calls"
      className="divide-y divide-by-border-engraved rounded-lg border border-by-border-engraved text-sm"
    >
      {items.map((item, index) => {
        const key = JSON.stringify([item.file.name, item.file.size]);
        const duplicate = seen.has(key);
        if (item.importId) seen.add(key);
        return (
          <li
            key={item.importId ?? `${item.file.name}-${index}`}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-3"
          >
            <span className="truncate" title={item.file.name}>
              {item.file.name}
            </span>
            <span className="shrink-0 text-xs text-neutral-500">{formatSize(item.file.size)}</span>
            {item.status === "queued" && duplicate && (
              <p className="col-span-2 text-xs">
                Same name and size as an earlier file. Remove this row if it’s the same call.
              </p>
            )}
            {item.status === "queued" && item.speakerHint && (
              <p className="col-span-2 text-xs">{item.speakerHint}</p>
            )}
            {representatives &&
              item.importId &&
              (item.attempted || !onAssign ? (
                <span className="col-span-2 text-xs">
                  {item.assignedRepId
                    ? (representatives.find((r) => r.id === item.assignedRepId)?.name ??
                      "Representative unavailable")
                    : defaultRep}
                </span>
              ) : (
                <select
                  className="col-span-2 min-w-0 rounded border text-xs"
                  aria-label={"Representative for " + item.file.name}
                  value={item.assignedRepId ?? ""}
                  onChange={(e) => onAssign(index, e.target.value)}
                >
                  <option value="">Default · {defaultRep}</option>
                  {representatives.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              ))}
            {onTime && item.status === "queued" && !item.callId && (
              <label className="col-span-2 flex flex-wrap items-center gap-2 text-xs">
                Call time (optional)
                <input
                  type="datetime-local"
                  className="min-w-0 max-w-full rounded border px-2 py-2"
                  aria-label={"Call time for " + item.file.name}
                  value={item.startedAt ?? ""}
                  aria-invalid={!!item.timeError}
                  onChange={(e) => onTime(index, e.target.value, e.target.validity.badInput)}
                  onBlur={(e) => onTime(index, e.target.value, e.target.validity.badInput)}
                />
              </label>
            )}
            <span
              role="status"
              className={`col-span-2 break-words text-xs ${item.status === "failed" || item.timeError ? "text-red-600" : "text-neutral-700"}`}
            >
              {item.timeError ??
                (item.status === "failed" && item.message
                  ? item.message
                  : item.status === "uploading" && item.progress !== undefined && item.progress < 1
                    ? `Uploading · ${Math.round(item.progress * 100)}%`
                    : LABEL[item.status])}
            </span>
            {onRemove && (item.status === "queued" || item.status === "failed") && !item.callId && (
              <button
                type="button"
                className="justify-self-start text-sm underline"
                aria-label={"Remove " + item.file.name}
                onClick={() => onRemove(index)}
              >
                Remove
              </button>
            )}
            {item.status === "failed" && item.importId && (
              <button
                type="button"
                className="justify-self-start text-sm underline disabled:opacity-50"
                aria-label={`Retry ${item.file.name}`}
                disabled={retryDisabled}
                onClick={() => onRetry(index)}
              >
                Retry
              </button>
            )}
            {item.status === "uploading" && item.progress !== undefined && item.progress < 1 && (
              <div
                className="page30-upload-progress col-span-2"
                role="progressbar"
                aria-label={`Uploading ${item.file.name}`}
                aria-valuenow={Math.round(item.progress * 100)}
              >
                <span style={{ transform: `scaleX(${item.progress})` }} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
