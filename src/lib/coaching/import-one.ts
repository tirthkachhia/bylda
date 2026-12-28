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
  organizationId: string;
  userId: string;
  repId: string;
  onProgress?: (uploaded: number, total: number) => void;
};

export type ImportResult = {
  callId: string;
  /** "queued" means the Gemini worker owns the rest; the list refreshes as it progresses. */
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
  if (input.startedAt) {
    const instant = new Date(input.startedAt);
    if (!Number.isFinite(instant.getTime()) || instant.getTime() > Date.now())
      throw new Error("Choose a valid call time in the past.");
    body.started_at = instant.toISOString();
  }
  if (type.extension === "txt") {
    const transcript = (await input.file.text()).trim();
    if (!transcript || transcript.length > 100_000)
      throw new Error("Provide a non-empty transcript up to 100,000 characters.");
    body.transcript = transcript;
  } else {
    const path = `${input.organizationId}/${input.userId}/${importId}.${type.extension}`;
    if (!input.audioUploaded) {
      const { error: uploadError } = input.onProgress
        ? await deps.upload(path, input.file, type.contentType, input.onProgress)
        : await deps.upload(path, input.file, type.contentType);
      if (uploadError && !uploadError.message.toLowerCase().includes("already exists"))
        throw new Error(uploadError.message);
      input.onAudioUploaded?.();
    }
    body.audio_path = path;
    body.content_type = type.contentType;
  }
  const imported = await deps.invoke("import-call", body);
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
  const analyzed = await deps.invoke("coaching-rescore", { call_id: importId, mode: "analyze" });
  if (analyzed.error || analyzed.data?.error)
    throw new Error(
      "Saved, but analysis could not be queued. Open the call to retry its saved transcript.",
    );
  return { callId: importId, status: "queued_analysis" };
}

// A newly selected File can have a different timestamp. Compare only retry
// candidates, in bounded chunks, so an edited file gets a separate identity.
async function sameRecording(previous: File, next: File) {
  if (previous.name !== next.name || previous.size !== next.size) return false;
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
export async function queueRecordings(current: UploadItem[], files: File[]): Promise<UploadItem[]> {
  const items = [...current];
  for (const file of files) {
    try {
      validateImportFile(file);
      let retry = -1;
      for (const [index, item] of items.entries()) {
        if (item.status === "failed" && item.importId && (await sameRecording(item.file, file))) {
          retry = index;
          break;
        }
      }
      if (retry === -1) {
        items.push({ file, status: "queued", importId: crypto.randomUUID() });
      } else {
        const { importId, audioUploaded, startedAt } = items[retry];
        items[retry] = { file, status: "queued", importId, audioUploaded, startedAt };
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
  if (file.name.split(".").pop()?.toLowerCase() === "txt") {
    if (!file.size) throw new Error("This file is empty. Choose a transcript with text.");
    if (file.size > 400_000) throw new Error("Choose a TXT transcript up to 100,000 characters.");
    return { extension: "txt", contentType: "text/plain" };
  }
  return validateCallFile(file);
}
