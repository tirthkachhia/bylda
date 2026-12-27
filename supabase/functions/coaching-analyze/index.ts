import { dispatchAnalysis } from "../_shared/coaching/analysis-dispatch.ts";
import { mainRoute } from "../_shared/coaching/terra-route.ts";
// coaching-analyze — internal bridge from the Cloudflare transcriber worker to analyze-call.
//
// Why this exists: analyze-call treats a request as internal only when its bearer
// equals the SUPABASE_SERVICE_ROLE_KEY value injected into the edge runtime, and
// that value is not the legacy service_role JWT an external caller can obtain. So
// the worker authenticates here with the shared COACHING_WORKER_SECRET, and this
// function makes the function-to-function call with the runtime's own key, the
// same way ingest-call-webhook dispatches analysis.
//
// verify_jwt = false in supabase/config.toml: the caller is a worker, not a user.
import { createClient } from "npm:@supabase/supabase-js@2.45.0";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function safeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("COACHING_WORKER_SECRET");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!secret || !serviceKey || !supabaseUrl) return json({ error: "Server not configured" }, 503);

  const supplied = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!safeEqual(supplied, secret)) return json({ error: "Unauthorized" }, 401);

  const body = (await req.json().catch(() => null)) as { call_id?: unknown } | null;
  const callId = typeof body?.call_id === "string" ? body.call_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return json({ error: "call_id is required" }, 400);

  // Only forward calls that exist and have a transcript to analyze.
  const admin = createClient(supabaseUrl, serviceKey);
  const { data: transcript } = await admin
    .from("call_transcripts")
    .select("id")
    .eq("call_id", callId)
    .limit(1)
    .maybeSingle();
  if (!transcript) return json({ error: "No transcript for this call" }, 404);

  const result = await dispatchAnalysis(
    supabaseUrl + "/functions/v1/analyze-call",
    serviceKey,
    callId,
    fetch,
    !!body && "last_attempt" in body && body.last_attempt === true,
  );
  if (result.status !== 200) return result;
  const progress = await result.clone().json();
  if (progress.state !== "completed") return result;
  const { data: call, error } = await admin
    .from("calls")
    .select("organization_id,user_id")
    .eq("id", callId)
    .single();
  if (error || !call) return json({ error: "Call unavailable" }, 503);
  if (!mainRoute(call.organization_id)) return result;
  // Older imports can have no assigned user. Use an existing workspace
  // member for queue routing only. Authorization still uses the worker secret.
  const userId =
    call.user_id ??
    (
      await admin
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", call.organization_id)
        .limit(1)
        .maybeSingle()
    ).data?.user_id;
  if (!userId) return json({ error: "Workspace unavailable" }, 503);
  const worker = Deno.env.get("COACHING_WORKER_URL");
  if (!worker) return json({ error: "Queue unavailable" }, 503);
  const queued = await fetch(worker.replace(/\/$/, "") + "/enqueue", {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
    body: JSON.stringify({
      items: [
        {
          kind: "canonical",
          call_id: callId,
          organization_id: call.organization_id,
          user_id: userId,
        },
      ],
    }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!queued?.ok) return json({ error: "Coaching dispatch failed" }, 502);
  return result;
});
