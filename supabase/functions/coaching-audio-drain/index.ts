import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { extensions } from "../_shared/coaching/openai-audio.ts";
Deno.serve(async (req) => {
  const nonce = req.headers.get("x-bylda-cron");
  if (req.method !== "POST" || !nonce || !/^[0-9a-f-]{36}$/.test(nonce))
    return new Response(null, { status: 401 });
  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const { data: valid, error } = await db.rpc("consume_bylda_cron_ticket", {
    p_slug: "coaching-audio-drain",
    p_ticket: nonce,
  });
  if (error || valid !== true) return new Response(null, { status: error ? 503 : 401 });
  const url = Deno.env.get("COACHING_WORKER_URL"),
    secret = Deno.env.get("COACHING_WORKER_SECRET");
  if (!url || !secret) return new Response(null, { status: 503 });
  const { data: rows, error: claimError } = await db.rpc("take_audio_queue");
  if (claimError) return new Response(null, { status: 503 });
  if (!rows.length) return Response.json({ queued: 0 });
  const items = rows.map((r: { audio_path: string }) => ({
    ...r,
    content_type:
      extensions[r.audio_path.split(".").pop()!.toLowerCase()] ?? "application/octet-stream",
    kind: "transcribe",
  }));
  const res = await fetch(url.replace(/\/$/, "") + "/enqueue", {
    method: "POST",
    headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok || (await res.json()).queued !== items.length)
    return new Response(null, { status: 502 });
  // A confirmed queue send can wait behind a long recording. Extend only
  // unclaimed reservations. A lost response retains the shorter retry lease.
  const { error: ackError } = await db
    .from("coaching_audio_waiting")
    .update({ sent_until: new Date(Date.now() + 15 * 60_000).toISOString() })
    .in(
      "call_id",
      rows.map((r: { call_id: string }) => r.call_id),
    )
    .gt("sent_until", new Date().toISOString())
    .lt("sent_until", new Date(Date.now() + 3 * 60_000).toISOString());
  if (ackError) console.error("Audio dispatch reservation unavailable", ackError.code);
  return Response.json({ queued: items.length });
});
