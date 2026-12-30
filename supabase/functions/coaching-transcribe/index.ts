import { transcribeStereo, DeferStereo } from "../_shared/coaching/stereo-speech.ts";
import { audioPressure, type Pressure } from "../_shared/coaching/audio-pressure.ts";
import {
  recordingLimit,
  transcriptionWindows,
  transcribeLongMp3,
  type Transcript,
} from "../_shared/coaching/long-mp3.ts";
import { shortSignal } from "../_shared/coaching/mp3-signal.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import {
  audioModel,
  extensions,
  maxAudioBytes,
  transcribeOpenAI,
  RecordingError,
  type Receipt,
  type SpeechCheckpoint,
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
    .select("call_id,stereo")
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
  const stereo = lease.stereo === true;
  let pressure: Pressure | undefined;
  const monitored: typeof fetch = async (input, init) => {
    let response: Response;
    try {
      response = await fetch(input, init);
    } catch (e) {
      pressure = { reason: "transport", seconds: 60 };
      throw e;
    }
    pressure = await audioPressure(response);
    return response;
  };
  const meter = async (r: Receipt) => {
    try {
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
        metadata: {
          call_id,
          ...(stereo ? { route: "stereo-pcm-v1", channel_reason: r.channelReason } : {}),
          billed_seconds: r.billedSeconds,
          ...(r.model === audioModel && r.actualCostUsd != null
            ? { cost_basis: "response_tokens_estimate" }
            : {}),
          ...(pressure ? { pressure } : {}),
        },
      });
      if (error) console.error("Transcription receipt unavailable", error.code);
    } catch {
      // A failed receipt must never force another paid transcription.
      console.error("Transcription receipt unavailable");
    }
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
        // Speaker assignment is separately billed and can fail after the
        // audio request succeeds. A partial result must never be scoreable.
        const tag = response.headers.get("etag");
        const table = "coaching_transcription_windows";
        const speech = (part: number): SpeechCheckpoint | undefined => {
          if (!tag) return;
          const version = JSON.stringify([
            stereo ? "channel-v1" : "speech-v1",
            path,
            tag,
            blob.size,
            windows?.length ?? 1,
          ]);
          return {
            load: async () => {
              const { data, error } = await db
                .from(table)
                .select("result")
                .eq("call_id", call_id)
                .eq("source_version", version)
                .eq("part", part)
                .maybeSingle();
              if (error) throw new Error("Speech checkpoint unavailable");
              return data?.result;
            },
            save: async (result) => {
              const { error } = await db
                .from(table)
                .insert({ call_id, source_version: version, part, result });
              if (error) throw new Error("Speech checkpoint save failed");
            },
            saveRoles: async (result) => {
              const { error } = await db
                .from(table)
                .update({ result })
                .eq("call_id", call_id)
                .eq("source_version", version)
                .eq("part", part)
                .is("result->roles", null);
              if (error) throw new Error("Voice checkpoint save failed");
            },
          };
        };
        const transcribeWindows = async (parts: NonNullable<typeof windows>) => {
          if (!tag) throw new Error("Missing recording version");
          const version = JSON.stringify(["mp3-v1", path, tag, blob.size]);
          const { data, error } = await db
            .from(table)
            .select("part,result")
            .eq("call_id", call_id)
            .eq("source_version", version);
          if (error) throw new Error("Checkpoint unavailable");
          const rows = new Map<number, Transcript>((data ?? []).map((r) => [r.part, r.result]));
          return transcribeLongMp3(parts, key, meter, monitored, {
            rows,
            speech,
            save: async (part, result) => {
              const { error } = await db
                .from(table)
                .insert({ call_id, source_version: version, part, result });
              if (error) throw new Error("Checkpoint save failed");
            },
          });
        };
        const row = stereo
          ? await transcribeStereo(blob, key, meter, monitored, speech)
          : windows
            ? await transcribeWindows(windows)
            : await transcribeOpenAI(
                blob.slice(0, blob.size, extensions[ext]),
                ext,
                key,
                meter,
                monitored,
                signal,
                speech(0),
              );
        const { error: save } = await db
          .from("call_transcripts")
          .insert({ call_id, organization_id, ...row });
        if (save) throw new Error("Save failed");
        receipt = { saved: true };
        await db.from("coaching_audio_waiting").delete().eq("call_id", call_id);
        if (!stereo)
          await db
            .from("coaching_audio_capacity")
            .update({ failures: 0, reason: null })
            .eq("singleton", true)
            .gt("failures", 0)
            .lte("paused_until", new Date().toISOString());
        if (tag)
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
        if (e instanceof Error && e.message === "Continue transcribing remaining windows")
          pressure = { reason: "window", seconds: 10 };
        receipt = e instanceof RecordingError ? { error: e.message } : { retry: true };
        if (stereo) {
          // Return a rejected pair to the paced diarizer. No partial evidence
          // reaches scoring. A provider outage pauses only the stereo queue.
          const reason =
            pressure?.reason ??
            (e instanceof DeferStereo
              ? e.message
              : e instanceof RecordingError
                ? "roles"
                : "interrupted");
          const { data: deferred, error } = await db.rpc("defer_stereo_audio", {
            p_call: call_id,
            p_delivery: delivery,
            p_reason: reason,
            p_seconds: pressure?.seconds ?? 0,
          });
          if (error || !deferred) console.error("Stereo deferral unavailable");
          receipt = { retry: true };
        } else if (pressure) {
          const { data: deferred } = await db.rpc("audio_backoff_budget", {
            p_call: call_id,
            p_delivery: delivery,
            p_reason: pressure.reason,
            p_daily: pressure.requestsPerDay ?? null,
            p_seconds: pressure.seconds,
          });
          // The worker redelivers after 30s. The shared claim gate acknowledges
          // the retry as busy while the durable queue owns the delayed attempt.
          receipt = deferred
            ? { retry: true }
            : { error: "Transcription paused. Recording saved for review." };
        } else if (e instanceof RecordingError) {
          await db.from("coaching_audio_waiting").delete().eq("call_id", call_id);
        }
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
