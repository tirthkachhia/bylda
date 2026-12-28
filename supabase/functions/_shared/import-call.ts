import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { coachingProcessingState } from "./coaching/processing-state.ts";

export const importHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...importHeaders, "Content-Type": "application/json" },
  });
export type ImportSource = {
  provider: "readymode";
  providerCallId: string;
  host: string;
  direction: "inbound" | "outbound";
  duration: number | null;
  startedAt: string | null;
  disposition: string | null;
  fromNumber: string | null;
  toNumber: string | null;
};

// Mirrors CALL_UPLOAD_TYPES in src/lib/call-upload.ts (edge functions cannot import src/).
const AUDIO_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  m4a: "audio/mp4",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
  flac: "audio/flac",
};

/** Hands one recording to the Gemini transcriber worker (bylda-coaching-transcriber). */
async function enqueueTranscription(item: {
  call_id: string;
  organization_id: string;
  user_id: string;
  audio_path: string;
  content_type: string;
}) {
  const url = Deno.env.get("COACHING_WORKER_URL")!;
  const secret = Deno.env.get("COACHING_WORKER_SECRET")!;
  const res = await fetch(`${url.replace(/\/$/, "")}/enqueue`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({ items: [item] }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok || (await res.json())?.queued !== 1)
    throw new Error("Missing transcription queue receipt");
}

/** Caller authenticates the user before entering this shared import pipeline. */
export async function importCall(
  client: SupabaseClient,
  user: { id: string },
  body: Record<string, unknown> | null,
  source?: ImportSource,
): Promise<Response> {
  if (
    !body ||
    typeof body.organization_id !== "string" ||
    typeof body.import_id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(body.import_id)
  )
    return json({ error: "Invalid import" }, 400);
  const { data: member } = await client
    .from("organization_members")
    .select("organization_id")
    .eq("organization_id", body.organization_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!member) return json({ error: "Workspace access required" }, 403);
  const repId = typeof body.rep_id === "string" ? body.rep_id : undefined;
  if (repId !== undefined && !/^[0-9a-f-]{36}$/i.test(repId))
    return json({ error: "Invalid rep" }, 400);
  if (repId) {
    const { data: rep } = await client
      .from("reps")
      .select("id")
      .eq("id", repId)
      .eq("organization_id", body.organization_id)
      .eq("status", "active")
      .maybeSingle();
    if (!rep) return json({ error: "Rep not found in this workspace" }, 400);
  }
  // The manual uploader emits UTC via toISOString(). Never infer an
  // occurrence time from upload time or override a connector timestamp.
  const manualTime = source ? null : body.started_at;
  if (
    manualTime != null &&
    (typeof manualTime !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(manualTime) ||
      !Number.isFinite(Date.parse(manualTime)) ||
      new Date(manualTime).toISOString() !== manualTime ||
      Date.parse(manualTime) > Date.now())
  )
    return json({ error: "Choose a valid call time in the past." }, 400);
  const transcriptInput = typeof body.transcript === "string" ? body.transcript.trim() : "";
  const details = typeof body.details === "string" ? body.details.trim() : "";
  const audioPath = typeof body.audio_path === "string" ? body.audio_path : "";
  if (
    transcriptInput.length > 100000 ||
    details.length > 8000 ||
    (!audioPath && !transcriptInput) ||
    body.consent !== true
  )
    return json(
      {
        error:
          "Provide audio or a transcript and confirm permission. Transcript limit: 100,000 characters; details: 8,000.",
      },
      400,
    );
  if (
    audioPath &&
    (!audioPath.startsWith(`${body.organization_id}/${user.id}/${body.import_id}.`) ||
      audioPath.includes(".."))
  )
    return json({ error: "Invalid audio path" }, 400);

  // Gemini route: the transcriber worker takes over when it is configured and no
  // transcript was supplied. Otherwise the original Whisper path runs unchanged.
  const extension = audioPath.split(".").pop()?.toLowerCase() ?? "";
  const contentType =
    typeof body.content_type === "string" && Object.values(AUDIO_TYPES).includes(body.content_type)
      ? body.content_type
      : (AUDIO_TYPES[extension] ?? "application/octet-stream");
  const useGemini =
    !!audioPath &&
    !transcriptInput &&
    !!Deno.env.get("COACHING_WORKER_URL") &&
    !!Deno.env.get("COACHING_WORKER_SECRET");

  // Use the authenticated client for all storage/database operations: RLS remains enforced.
  let transcript = transcriptInput;
  let transcriptionStatus = transcript ? "supplied" : useGemini ? "queued" : "not_configured";
  if (audioPath) {
    const { data: signed, error } = await client.storage
      .from("call-audio")
      .createSignedUrl(audioPath, 180);
    if (error || !signed)
      return json({ error: "Audio upload was not found or is inaccessible" }, 400);
    const worker = Deno.env.get("TRANSCRIPTION_WORKER_URL");
    const secret = Deno.env.get("CALL_TRANSCRIPTION_SECRET");
    if (!useGemini && !transcript && worker && secret) {
      try {
        const response = await fetch(worker, {
          method: "POST",
          headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            recording_url: signed.signedUrl,
            provider: source?.provider ?? "manual_upload",
            language: "en",
          }),
          signal: AbortSignal.timeout(90000),
        });
        transcriptionStatus = `worker_http_${response.status}`;
        const result = await response.json();
        if (!response.ok || typeof result.transcript !== "string" || !result.transcript.trim())
          throw new Error("Transcription failed");
        transcript = result.transcript.trim().slice(0, 100000);
        transcriptionStatus = "completed";
      } catch {
        if (!transcriptionStatus.startsWith("worker_http_")) transcriptionStatus = "failed";
      }
    }
  }
  const callId = body.import_id;
  const queueItem = {
    call_id: callId,
    organization_id: body.organization_id,
    user_id: user.id,
    audio_path: audioPath,
    content_type: contentType,
  };
  // Retries use a stable import id, scoped to its creator and workspace.
  const { data: existing, error: lookupError } = await client
    .from("calls")
    .select("id,user_id,organization_id,rep_id,metadata")
    .eq("id", callId)
    .maybeSingle();
  if (lookupError) return json({ error: "Could not check this import. Retry." }, 503);
  if (
    existing &&
    (existing.user_id !== user.id || existing.organization_id !== body.organization_id)
  )
    return json({ error: "Import ID already in use" }, 409);
  // Reserve before sending. A lost receipt must never reset a worker that
  // advanced while /enqueue was in flight. A crash before dispatch leaves a
  // short recoverable reservation, distinct from an acknowledged queue job.
  const reservation = useGemini
    ? {
        coaching_stage: "queued",
        coaching_updated_at: new Date().toISOString(),
        coaching_error: null,
        coaching_enqueue_id: crypto.randomUUID(),
      }
    : {};
  const replaceMetadata = (before: Record<string, unknown>, after: Record<string, unknown>) =>
    client
      .from("calls")
      .update({ metadata: after })
      .eq("id", callId)
      .eq("user_id", user.id)
      .eq("organization_id", queueItem.organization_id)
      .eq("metadata", JSON.stringify(before))
      .select("id")
      .maybeSingle();
  async function dispatch(reserved: Record<string, unknown>, retry: boolean) {
    const settled = { ...reserved };
    delete settled.coaching_enqueue_id;
    const accepted = await enqueueTranscription(queueItem).then(
      () => true,
      () => false,
    );
    const failure =
      "Call saved. We could not confirm transcription was queued. Retry this recording.";
    const result = await replaceMetadata(
      reserved,
      accepted
        ? settled
        : {
            ...settled,
            coaching_stage: "failed",
            coaching_error: failure,
          },
    );
    // No matching row means the worker or another writer already advanced.
    // Never restore the old snapshot or dispatch again inside this request.
    if (!accepted) return json({ error: failure }, 502);
    if (result.error)
      return json({ error: "Recording queued. Check the call before retrying." }, 503);
    return json({
      call_id: callId,
      ...(retry ? { already_imported: true } : {}),
      transcript_available: false,
      transcription_status: "queued",
      coaching_stage: "queued",
    });
  }
  if (existing) {
    if (
      useGemini &&
      (existing.metadata?.audio_path !== audioPath ||
        (!source && existing.rep_id !== (repId ?? null)))
    )
      return json({ error: "This import belongs to a different recording or rep." }, 409);
    const { data: saved, error: readError } = await client
      .from("call_transcripts")
      .select("id")
      .eq("call_id", callId)
      .limit(1)
      .maybeSingle();
    if (readError) return json({ error: "Could not check saved transcript" }, 500);
    const stage = existing.metadata?.coaching_stage;
    const updated = existing.metadata?.coaching_updated_at;
    const pending = stage === "queued" && existing.metadata?.coaching_enqueue_id;
    if (useGemini && pending && Date.now() - Date.parse(updated) < 60000)
      return json(
        { error: "Still confirming the upload. Check the call or retry in a minute." },
        409,
      );
    const resuming = saved ? !source : useGemini;
    if (
      resuming &&
      !pending &&
      (stage === "analyzed" || !coachingProcessingState(stage, updated).canRetry)
    ) {
      // Return an existing receipt, even if the transcript arrived while
      // the first response was lost. The client must not queue a rescore.
      return json({
        call_id: callId,
        already_imported: true,
        transcript_available: !!saved,
        transcription_status: existing.metadata.transcription_status,
        coaching_stage: stage,
      });
    }
    if (!saved && transcript) {
      const { error } = await client.from("call_transcripts").insert({
        call_id: callId,
        organization_id: body.organization_id,
        transcript_text: transcript,
        speaker_segments: [],
      });
      if (error) return json({ error: "Could not save transcript. Retry." }, 500);
    }
    if (transcript) {
      const { error } = await client
        .from("calls")
        .update({ metadata: { ...existing.metadata, transcription_status: transcriptionStatus } })
        .eq("id", callId)
        .eq("user_id", user.id);
      if (error)
        return json(
          { error: "Transcript saved, but import status could not be updated. Retry." },
          500,
        );
    }
    if (useGemini && !saved) {
      const reserved = { ...existing.metadata, ...reservation };
      const { data: claimed, error } = await replaceMetadata(existing.metadata, reserved);
      if (error) return json({ error: "Could not prepare transcription. Retry." }, 503);
      if (!claimed)
        return json({ error: "Processing changed. Check the call before retrying." }, 409);
      return dispatch(reserved, true);
    }
    return json({
      call_id: callId,
      already_imported: true,
      transcript_available: !!saved || !!transcript,
      transcription_status: transcriptionStatus,
    });
  }
  const metadata = {
    recording_name:
      typeof body.recording_name === "string" ? body.recording_name.trim().slice(0, 255) : null,
    ...(source ? { ingestion: "readymode-chrome-extension", source_host: source.host } : {}),
    audio_path: audioPath || null,
    supplied_details: details,
    transcription_status: transcriptionStatus,
    permission_confirmed_at: new Date().toISOString(),
    ...reservation,
  };
  const { error: callError } = await client.from("calls").insert({
    id: callId,
    organization_id: body.organization_id,
    user_id: user.id,
    provider: source?.provider ?? "manual_upload",
    provider_call_id: source?.providerCallId ?? callId,
    rep_id: repId ?? null,
    status: "completed",
    direction: source?.direction ?? "outbound",
    ...(manualTime ? { started_at: manualTime } : {}),
    ...(source
      ? {
          duration: source.duration,
          started_at: source.startedAt,
          disposition: source.disposition,
          from_number: source.fromNumber,
          to_number: source.toNumber,
        }
      : {}),
    metadata,
  });
  if (callError) return json({ error: "Could not save call; your audio remains uploaded" }, 500);
  if (useGemini) return dispatch(metadata, false);
  if (transcript) {
    const { error } = await client.from("call_transcripts").insert({
      call_id: callId,
      organization_id: body.organization_id,
      transcript_text: transcript,
      speaker_segments: [],
    });
    if (error) {
      await client.from("calls").delete().eq("id", callId).eq("user_id", user.id);
      return json({ error: "Transcript could not be saved. Retry this import." }, 500);
    }
  }
  return json({
    call_id: callId,
    transcript_available: !!transcript,
    transcription_status: transcriptionStatus,
  });
}
