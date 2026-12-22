// Re-analysis uses saved transcript text by default. Explicit rescoring also uses
// saved structured turns. Neither mode downloads or transcribes the audio.
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { coachingProcessingState } from "../_shared/coaching/processing-state.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const workerUrl = Deno.env.get("COACHING_WORKER_URL");
  const secret = Deno.env.get("COACHING_WORKER_SECRET");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!workerUrl || !secret || !serviceKey)
    return json({ error: "Scoring is not configured" }, 503);

  const authorization = req.headers.get("Authorization") ?? "";
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authorization } },
  });
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return json({ error: "Sign in to re-score calls" }, 401);

  const body = (await req.json().catch(() => null)) as { call_id?: unknown; mode?: unknown } | null;
  if (
    body?.mode !== undefined &&
    body.mode !== "analyze" &&
    body.mode !== "rescore" &&
    body.mode !== "canonical"
  )
    return json({ error: "mode must be analyze, rescore or canonical" }, 400);
  const mode =
    body?.mode === "canonical" ? "canonical" : body?.mode === "rescore" ? "rescore" : "analyze";
  const callId = typeof body?.call_id === "string" ? body.call_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return json({ error: "call_id is required" }, 400);

  // RLS on calls proves membership: a call the user cannot read does not exist for them.
  const { data: call } = await client
    .from("calls")
    .select("id, organization_id, user_id, rep_id, metadata")
    .eq("id", callId)
    .maybeSingle();
  if (!call) return json({ error: "Call not found" }, 404);
  if (
    mode !== "canonical" &&
    !coachingProcessingState(call.metadata?.coaching_stage, call.metadata?.coaching_updated_at)
      .canRetry
  )
    return json(
      { error: "Analysis is still reporting progress. Wait for the current job before retrying." },
      409,
    );

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  const { data: transcript } = await admin
    .from("call_transcripts")
    .select("structured_turns,transcript_text")
    .eq("organization_id", call.organization_id)
    .eq("call_id", callId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (mode !== "rescore" && !transcript?.transcript_text?.trim())
    return json(
      {
        error:
          "No saved transcript. Upload a transcript or explicitly transcribe the recording first.",
      },
      409,
    );
  if (
    mode === "rescore" &&
    (!Array.isArray(transcript?.structured_turns) || transcript.structured_turns.length === 0)
  )
    return json({ error: "This call has no structured transcript to score" }, 409);

  if (mode === "canonical") {
    const { data: manager } = await client.rpc("coaching_can_manage_rep", {
      org: call.organization_id,
      rep: call.rep_id,
    });
    if (!manager) return json({ error: "Manager access is required" }, 403);
    await admin
      .from("coaching_canonical_jobs")
      .update({ status: "queued", error_message: null, updated_at: new Date().toISOString() })
      .eq("call_id", callId)
      .eq("status", "failed")
      .is("lease_token", null);
    const response = await fetch(`${workerUrl.replace(/\/$/, "")}/enqueue`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [
          {
            kind: "canonical",
            call_id: callId,
            organization_id: call.organization_id,
            user_id: call.user_id ?? user.id,
          },
        ],
      }),
      signal: AbortSignal.timeout(15000),
    }).catch(() => null);
    if (!response?.ok) {
      await admin
        .from("coaching_canonical_jobs")
        .update({
          status: "failed",
          error_message: "Canonical analysis could not be queued. Retry the saved transcript.",
        })
        .eq("call_id", callId)
        .eq("status", "queued")
        .is("lease_token", null);
      return json(
        { error: "Canonical analysis could not be queued. Retry the saved transcript." },
        502,
      );
    }
    return json({
      ok: true,
      call_id: callId,
      canonical_state: "queued",
      source: "saved_transcript",
    });
  }

  let resumeRequest = call.metadata?.behavior_request_id;
  if (mode === "analyze" && resumeRequest) {
    const { data: progress, error: progressError } = await admin
      .from("coaching_analysis_progress")
      .select("completed")
      .eq("call_id", callId)
      .maybeSingle();
    if (progressError) return json({ error: "Saved analysis progress could not be checked" }, 503);
    if (progress?.completed || call.metadata?.coaching_stage === "analyzed") resumeRequest = null;
  }
  const queuedMetadata = {
    ...(call.metadata ?? {}),
    coaching_stage: mode === "rescore" ? "scoring" : "analyzing",
    scoring_error: null,
    coaching_error: null,
    coaching_updated_at: new Date().toISOString(),
    behavior_request_id:
      mode === "analyze"
        ? (resumeRequest ?? crypto.randomUUID())
        : call.metadata?.behavior_request_id,
  };
  let stageUpdate = admin.from("calls").update({ metadata: queuedMetadata }).eq("id", callId);
  stageUpdate =
    call.metadata == null
      ? stageUpdate.is("metadata", null)
      : stageUpdate.eq("metadata", JSON.stringify(call.metadata));
  const { data: prepared, error: stageError } = await stageUpdate.select("id").maybeSingle();

  if (stageError) return json({ error: "Could not prepare re-analysis" }, 500);
  if (!prepared)
    return json({ error: "The processing state changed. Refresh before retrying." }, 409);

  const res = await fetch(`${workerUrl.replace(/\/$/, "")}/enqueue`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      items: [
        {
          kind: mode === "rescore" ? "score" : "analyze",
          call_id: callId,
          organization_id: call.organization_id,
          user_id: call.user_id ?? user.id,
        },
      ],
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res || !res.ok) {
    // Report an enqueue failure without overwriting a worker that already advanced.
    await admin
      .from("calls")
      .update({
        metadata: {
          ...(call.metadata ?? {}),
          coaching_stage: "analysis_failed",
          coaching_error: "Could not confirm re-analysis queue. Retry.",
        },
      })
      .eq("id", callId)
      .eq("metadata", JSON.stringify(queuedMetadata));
    return json({ error: "Could not confirm re-analysis queue. Retry." }, 502);
  }

  return json({
    ok: true,
    call_id: callId,
    coaching_stage: mode === "rescore" ? "scoring" : "analyzing",
    source: "saved_transcript",
  });
});
