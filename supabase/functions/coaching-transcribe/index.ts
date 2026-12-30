import {
  recordingLimit,
  transcriptionWindows,
  transcribeLongMp3,
  type Transcript,
} from "../_shared/coaching/long-mp3.ts";
import { shortSignal } from "../_shared/coaching/mp3-signal.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import {
  extensions,
  maxAudioBytes,
  transcribeOpenAI,
  RecordingError,
  type Receipt,
} from "../_shared/coaching/openai-audio.ts";

function authorized(req: Request, secret: string) {
  const value = req.headers.get("Authorization") ?? "",
    expected = "Bearer " + secret;
  if (!secret || value.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++)
    difference |= value.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST" || !authorized(req, Deno.env.get("COACHING_WORKER_SECRET") ?? ""))
    return new Response(null, { status: 401 });
  const url = Deno.env.get("SUPABASE_URL"),
    service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    key = Deno.env.get("BYLDA_COACHING_API_KEY") || Deno.env.get("OPENAI_API_KEY");
  if (!url || !service || !key) return new Response(null, { status: 503 });
  const { call_id, delivery } = (await req.json().catch(() => null)) ?? {};
  if (
    typeof call_id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(call_id) ||
    typeof delivery !== "string" ||
    !delivery
  )
    return new Response(null, { status: 400 });
  const db = createClient(url, service);
  const { data: lease, error } = await db
    .from("coaching_transcription_claims")
    .select("call_id")
    .eq("call_id", call_id)
    .eq("delivery_id", delivery)
    .gt("lease_expires_at", new Date().toISOString())
    .maybeSingle();
  if (error || !lease) return new Response(null, { status: error ? 503 : 409 });
  const { data: call } = await db
    .from("calls")
    .select("user_id,organization_id,metadata")
    .eq("id", call_id)
    .single();
  if (!call) return new Response(null, { status: 404 });
  const { user_id, organization_id, metadata } = call;
  const path = metadata?.audio_path,
    ext = typeof path === "string" ? path.split(".").pop()?.toLowerCase() : "";
  if (
    !metadata?.permission_confirmed_at ||
    !ext ||
    !Object.hasOwn(extensions, ext) ||
    path !== organization_id + "/" + user_id + "/" + call_id + "." + ext
  )
    return new Response(null, { status: 403 });
  const { data: member, error: lookup } = await db
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", organization_id)
    .eq("user_id", user_id)
    .maybeSingle();
  if (lookup || !member) return new Response(null, { status: lookup ? 503 : 403 });
  const meter = async (r: Receipt) => {
    const { error } = await db.from("usage_events").insert({
      user_id,
      organization_id,
      event_type: "call_transcription",
      resource_key: "coaching-transcriber",
      credits_used: 0,
      tokens_in: r.tokensIn,
      tokens_out: r.tokensOut,
      model: r.model,
      duration_ms: r.durationMs,
      status: r.status,
      provider_name: "openai",
      actual_cost_usd: r.actualCostUsd,
      routing_reason: "coaching_transcriber",
      metadata: { call_id, billed_seconds: r.billedSeconds },
    });
    if (error) console.error("Transcription receipt unavailable", error.code);
  };
  // Only return a receipt. Keep the connection active during long transcriptions.
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const keepalive = setInterval(() => controller.enqueue(encoder.encode(" ")), 15000);
      let receipt: { saved?: boolean; error?: string; retry?: boolean };
      try {
        const response = await fetch(url + "/storage/v1/object/call-audio/" + path, {
          headers: { Authorization: "Bearer " + service, apikey: service },
          redirect: "error",
          signal: AbortSignal.timeout(60000),
        });
        if (!response.ok || !response.body) throw new Error("Recording unavailable");
        if (
          Number(response.headers.get("content-length")) >
          (ext === "mp3" ? recordingLimit : maxAudioBytes)
        ) {
          await response.body.cancel();
          throw new RecordingError(
            "Your recording is saved. Choose a compressed file up to 25 MB or upload a TXT transcript.",
          );
        }
        const blob = await response.blob();
        const windows = ext === "mp3" ? await transcriptionWindows(blob) : undefined;
        const signal =
          windows || Deno.env.get("BYLDA_DISABLE_TIMED_AUDIO") === "true"
            ? undefined
            : await shortSignal(blob, ext).catch(() => undefined);
        const transcribeWindows = async (parts: NonNullable<typeof windows>) => {
          const tag = response.headers.get("etag");
          if (!tag) throw new Error("Missing recording version");
          const version = JSON.stringify(["mp3-v1", path, tag, blob.size]);
          const table = "coaching_transcription_windows";
          const { data, error } = await db
            .from(table)
            .select("part,result")
            .eq("call_id", call_id)
            .eq("source_version", version);
          if (error) throw new Error("Checkpoint unavailable");
          const rows = new Map<number, Transcript>((data ?? []).map((r) => [r.part, r.result]));
          return transcribeLongMp3(parts, key, meter, fetch, {
            rows,
            save: async (part, result) => {
              const { error } = await db
                .from(table)
                .insert({ call_id, source_version: version, part, result });
              if (error) throw new Error("Checkpoint save failed");
            },
          });
        };
        const row = windows
          ? await transcribeWindows(windows)
          : await transcribeOpenAI(
              blob.slice(0, blob.size, extensions[ext]),
              ext,
              key,
              meter,
              fetch,
              signal,
            );
        const { error: save } = await db
          .from("call_transcripts")
          .insert({ call_id, organization_id, ...row });
        if (save) throw new Error("Save failed");
        receipt = { saved: true };
        if (windows)
          await db
            .from("coaching_transcription_windows")
            .delete()
            .eq("call_id", call_id)
            .then(
              ({ error }) => {
                if (error) console.error("Could not clear transcription checkpoints");
              },
              () => console.error("Could not clear transcription checkpoints"),
            );
      } catch (e) {
        receipt = e instanceof RecordingError ? { error: e.message } : { retry: true };
      } finally {
        clearInterval(keepalive);
      }
      controller.enqueue(encoder.encode(JSON.stringify(receipt)));
      controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
});
