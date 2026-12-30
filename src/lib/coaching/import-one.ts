import { originalTime } from "./original-time";
import { validateCallFile } from "@/lib/call-upload";
import type { UploadItem } from "./types";

type InvokeResponse = { data: Record<string, unknown> | null; error: unknown };

export type ImportDeps = {
  upload: (
    path: string,
    file: File,
    contentType: string,
    onProgress?: (uploaded: number, total: number) => void,
  ) => Promise<{ error: { message: string } | null }>;
  invoke: (name: string, body: Record<string, unknown>) => Promise<InvokeResponse>;
};

export type ImportInput = {
  startedAt?: string;
  file: File;
  importId?: string;
  audioUploaded?: boolean;
  onAudioUploaded?: () => void;
  onCallSaved?: (callId: string) => void;
  organizationId: string;
  userId: string;
  repId: string;
  onProgress?: (uploaded: number, total: number) => void;
};

export type ImportResult = {
  callId: string;
  /** "queued" means the transcription worker owns the rest; the list refreshes as it progresses. */
  status: "queued_analysis" | "saved_no_transcript" | "queued" | "analyzed";
};

async function failureMessage(response: InvokeResponse, fallback: string) {
  const message = response.data?.error;
  if (typeof message === "string" && message) return message;
  // Supabase returns non-2xx function bodies on FunctionsHttpError.context.
  const context = (response.error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = await context.clone().json();
      if (typeof body?.error === "string" && body.error) return body.error;
    } catch {
      // A proxy may have returned a non-JSON error page.
    }
  }
  return fallback;
}

async function readTranscript(file: File) {
  const text = (
    typeof file.text === "function"
      ? await file.text()
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () =>
            reject(new Error("Could not read this transcript. Choose the file again."));
          reader.readAsText(file);
        })
  ).trim();
  if (!text || text.length > 100_000)
    throw new Error("Provide a non-empty transcript up to 100,000 characters.");
  if (text.includes("\0") || text.includes("\uFFFD"))
    throw new Error("Save this transcript as UTF-8 plain text and choose it again.");
  return text;
}

export function callTimeError(value: string) {
  if (!value) return;
  try {
    originalTime(value);
  } catch (error) {
    return error instanceof Error ? error.message : "Check the original call time.";
  }
}

/**
 * Runs the existing media or supplied-transcript pipeline, then analysis.
 * Dependencies are injected for local verification. One import ID is reused
 * across the storage and function steps; TXT uses the supplied-transcript API.
 */
export async function importRecording(input: ImportInput, deps: ImportDeps): Promise<ImportResult> {
  const type = validateImportFile(input.file);
  const importId = input.importId ?? crypto.randomUUID();
  const body: Record<string, unknown> = {
    organization_id: input.organizationId,
    import_id: importId,
    consent: true,
    rep_id: input.repId,
    recording_name: input.file.name.slice(0, 255),
  };
  if (input.startedAt) body.started_at = originalTime(input.startedAt);
  if (type.extension === "txt") {
    body.transcript = await readTranscript(input.file);
  } else {
    const compress = input.file.size > 25_000_000;
    const extension = compress ? "mp3" : type.extension;
    const contentType = compress ? "audio/mpeg" : type.contentType;
    const path = `${input.organizationId}/${input.userId}/${importId}.${extension}`;
    if (!input.audioUploaded) {
      const file = compress
        ? await (await import("./compress-call")).compressCall(input.file)
        : input.file;
      const { error: uploadError } = input.onProgress
        ? await deps.upload(path, file, contentType, input.onProgress)
        : await deps.upload(path, file, contentType);
      if (uploadError && !uploadError.message.toLowerCase().includes("already exists"))
        throw new Error(uploadError.message);
      input.onAudioUploaded?.();
    }
    body.audio_path = path;
    body.content_type = contentType;
  }
  let imported = await deps.invoke("import-call", body);
  // A network error may follow a successful save. Confirm the same ID once.
  // Never replay explicit server errors or trigger a second analysis request.
  if ((imported.error as { name?: string } | null)?.name === "FunctionsFetchError") {
    imported = await deps.invoke("import-call", body);
  }
  if (imported.error || imported.data?.error)
    throw new Error(await failureMessage(imported, "Import failed"));
  const stage = imported.data?.coaching_stage;
  if (stage === "queued" || stage === "transcribing") return { callId: importId, status: "queued" };
  if (imported.data?.already_imported) {
    if (stage === "analyzed") return { callId: importId, status: "analyzed" };
    if (stage === "transcribed" || stage === "scoring" || stage === "analyzing")
      return { callId: importId, status: "queued_analysis" };
  }
  if (typeof imported.data?.transcript_available !== "boolean")
    throw new Error("The call save was not confirmed. Retry this file to check its status.");
  if (!imported.data.transcript_available)
    return { callId: importId, status: "saved_no_transcript" };
  input.onCallSaved?.(importId);
  const analyzed = await deps
    .invoke("coaching-rescore", { call_id: importId, mode: "analyze" })
    .catch(() => null);
  if (!analyzed || analyzed.error || analyzed.data?.error || analyzed.data?.ok !== true)
    throw new Error("Call saved. We couldn’t confirm analysis. Check the call or retry this row.");
  return { callId: importId, status: "queued_analysis" };
}

// Compare contents in bounded chunks. Same-size edits are separate calls.
async function sameRecording(previous: File, next: File) {
  if (previous === next) return true;
  if (previous.size !== next.size) return false;
  const chunk = 1024 * 1024;
  for (let i = 0; i < next.size; i += chunk) {
    const [left, right] = await Promise.all(
      [previous, next].map(
        async (file) => new Uint8Array(await file.slice(i, i + chunk).arrayBuffer()),
      ),
    );
    if (left.some((byte, index) => byte !== right[index])) return false;
  }
  return true;
}

/** Only an unfinished row in this uploader can be resumed, once per selection. */
export async function queueRecordings(
  current: UploadItem[],
  files: File[],
  onDuplicate?: (name: string) => void,
): Promise<UploadItem[]> {
  const items = [...current];
  nextFile: for (const file of files) {
    try {
      const type = validateImportFile(file);
      let speakerHint: string | undefined;
      if (type.extension === "txt") {
        const text = await readTranscript(file);
        // Keep unlabeled transcripts usable, but never infer a speaker from a name.
        const lines = text.split("\n").map((line) => line.trim());
        if (
          !lines.some((line) => /^(rep|agent):\s*\S/i.test(line)) ||
          !lines.some((line) => /^(buyer|customer):\s*\S/i.test(line))
        ) {
          speakerHint =
            "Some speakers are unclear. Label both sides with Rep: and Buyer: for more precise coaching.";
        }
      }
      let retry = -1;
      for (const [index, item] of items.entries()) {
        if (!item.importId) continue;
        if (item.status === "failed") {
          if (item.file.name === file.name && (await sameRecording(item.file, file))) {
            retry = index;
            break;
          }
        } else if (onDuplicate && (await sameRecording(item.file, file))) {
          onDuplicate(file.name);
          continue nextFile;
        }
      }
      if (retry === -1) {
        items.push({ file, status: "queued", importId: crypto.randomUUID(), speakerHint });
      } else {
        const { importId, audioUploaded, startedAt, callId, assignedRepId, attempted } =
          items[retry];
        items[retry] = {
          file,
          status: "queued",
          importId,
          audioUploaded,
          assignedRepId,
          attempted,
          startedAt,
          callId,
          speakerHint,
        };
      }
    } catch (error) {
      items.push({
        file,
        status: "failed",
        message: error instanceof Error ? error.message : "Invalid file",
      });
    }
  }
  return items;
}

/** Text imports use the supplied-transcript API, never the audio bucket. */
export function validateImportFile(file: { name: string; size: number }) {
  if (/\.txt$/i.test(file.name)) {
    if (!file.size) throw new Error("This file is empty. Choose a transcript with text.");
    if (file.size > 400_000) throw new Error("Choose a TXT transcript up to 100,000 characters.");
    return { extension: "txt", contentType: "text/plain" };
  }
  return validateCallFile(file);
}
