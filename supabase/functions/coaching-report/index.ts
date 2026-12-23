// Weekly and on-demand briefs share the same verified evidence as Home and Calls.
import { reportingWindow } from "../_shared/coaching/report-window.ts";
import { buildCanonicalBrief, type BriefFinding } from "../_shared/coaching/canonical-brief.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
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

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) return json({ error: "Reports are not configured" }, 503);

  const authorization = req.headers.get("Authorization") ?? "";
  const body = (await req.json().catch(() => null)) as {
    rep_id?: unknown;
    days?: unknown;
    requested_by?: unknown;
    request_key?: unknown;
    cadence?: unknown;
    window_start?: unknown;
    window_end?: unknown;
  } | null;
  const internal = authorization === `Bearer ${serviceKey}`;
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authorization } },
  });
  const user = internal
    ? typeof body?.requested_by === "string" && /^[0-9a-f-]{36}$/i.test(body.requested_by)
      ? { id: body.requested_by }
      : null
    : (await client.auth.getUser()).data.user;
  if (!user) return json({ error: "Sign in to generate reports" }, 401);

  const repId = typeof body?.rep_id === "string" ? body.rep_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(repId)) return json({ error: "rep_id is required" }, 400);
  let window;
  try {
    window = reportingWindow(body?.days, body?.window_start, body?.window_end);
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : "Invalid reporting window" },
      400,
    );
  }
  const { days, periodStart, periodEnd } = window;
  const period = { start: isoDate(periodStart), end: isoDate(periodEnd) };

  // RLS on reps proves membership: a rep the user cannot read does not exist for them.
  const { data: rep } = await client
    .from("reps")
    .select("id, organization_id, name, playbook_id")
    .eq("id", repId)
    .eq("excluded_from_metrics", false)
    .maybeSingle();
  if (!rep) return json({ error: "Rep not found" }, 404);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  {
    const { data: member } = await admin
      .from("organization_members")
      .select("role")
      .eq("organization_id", rep.organization_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!member || !["owner", "admin", "manager"].includes(member.role))
      return json({ error: "Manager access is required to generate reports" }, 403);
    if (member.role === "manager") {
      const { data: agent } = await admin
        .from("reps")
        .select("created_by")
        .eq("id", repId)
        .eq("excluded_from_metrics", false)
        .maybeSingle();
      const { data: teams, error: teamError } = await admin
        .from("coaching_teams")
        .select("id,manager_id")
        .eq("organization_id", rep.organization_id)
        .contains("rep_ids", [repId]);
      const ownsTeam = teams?.some((team) => team.manager_id === user.id);
      const unassignedCreator =
        agent?.created_by === user.id && !teams?.some((team) => team.manager_id);
      if (teamError || (!ownsTeam && !unassignedCreator))
        return json({ error: "Agent is outside your team" }, 403);
    }
  }
  if (
    !internal &&
    body?.request_key !== undefined &&
    (typeof body.request_key !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.request_key))
  )
    return json({ error: "Use a UUID request key for report generation" }, 400);
  const requestKey =
    typeof body?.request_key === "string"
      ? internal
        ? body.request_key.slice(0, 250)
        : `manual:${rep.organization_id}:${user.id}:${body.request_key}`
      : null;
  if (requestKey) {
    const { data: existing, error } = await admin
      .from("coaching_reports")
      .select(
        "id,rep_id,source_window_days,window_start,window_end,status,report,call_count,created_at",
      )
      .eq("request_key", requestKey)
      .eq("organization_id", rep.organization_id)
      .maybeSingle();
    if (error) return json({ error: "Could not check scheduled report" }, 500);
    if (
      existing &&
      (existing.rep_id !== repId ||
        (existing.source_window_days != null && existing.source_window_days !== days))
    )
      return json({ error: "This request key belongs to a different reporting scope" }, 409);
    if (
      existing &&
      body?.window_start !== undefined &&
      (Date.parse(existing.window_start ?? "") !== periodStart.getTime() ||
        Date.parse(existing.window_end ?? "") !== periodEnd.getTime())
    )
      return json({ error: "This request key belongs to different source boundaries" }, 409);
    if (
      existing &&
      (existing.status === "failed" ||
        (existing.status === "running" &&
          Date.parse(existing.created_at) < Date.now() - 15 * 60000))
    ) {
      const { error: resetError } = await admin
        .from("coaching_reports")
        .update({
          request_key: null,
          status: "failed",
          error_message: "Superseded by a scheduled retry",
        })
        .eq("id", existing.id)
        .eq("request_key", requestKey);
      if (resetError) return json({ error: "Could not recover the scheduled report" }, 503);
    } else if (existing)
      return json(
        {
          ok: existing.status === "completed",
          report_id: existing.id,
          report: existing.report,
          call_count: existing.call_count,
          status: existing.status,
          ...(existing.status === "failed" ? { error: "Scheduled report previously failed" } : {}),
        },
        existing.status === "completed" ? 200 : 409,
      );
  }

  const { data: previousReport, error: priorError } = await admin
    .from("coaching_reports")
    .select("id,report")
    .eq("organization_id", rep.organization_id)
    .eq("rep_id", repId)
    .eq("status", "completed")
    .lte("window_end", periodStart.toISOString())
    .order("window_end", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (priorError) return json({ error: "Could not check the previous focus" }, 503);
  const items: BriefFinding[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await admin
      .from("coaching_current_canonical_observations")
      .select(
        "id,call_id,run_id,behavior_key,observed,anchor,opportunity,explanation,call_occurred_at,evidence",
      )
      .eq("organization_id", rep.organization_id)
      .eq("rep_id", repId)
      .gte("call_occurred_at", periodStart.toISOString())
      .lt("call_occurred_at", periodEnd.toISOString())
      .order("call_occurred_at", { ascending: false })
      .order("id")
      .range(offset, offset + 499);
    if (error || !data) return json({ error: "Could not load verified findings." }, 503);
    items.push(...(data as BriefFinding[]));
    if (data.length < 500) break;
    if (items.length >= 10000)
      return json({ error: "Choose a shorter period for this report." }, 422);
  }
  const report = buildCanonicalBrief(items, previousReport?.report?.focus_key);
  if (!report)
    return json(
      {
        error:
          "No verified findings for this rep in that period. Choose a longer period or check the analysis in Calls.",
      },
      409,
    );
  const callIds = [...new Set(items.map((i) => i.call_id))];
  const input = {
    behavior_run_ids: [...new Set(items.map((i) => i.run_id))],
    observation_ids: items.map((i) => i.id),
    adherence: [],
  };
  const { data: row, error: insertError } = await admin
    .from("coaching_reports")
    .insert({
      organization_id: rep.organization_id,
      rep_id: rep.id,
      created_by: user.id,
      period_start: period.start,
      period_end: period.end,
      trigger: internal ? "scheduled" : "manual",
      publication_cadence:
        internal && ["daily", "weekly"].includes(String(body?.cadence))
          ? String(body?.cadence)
          : days === 1
            ? "daily"
            : days === 7
              ? "weekly"
              : days === 30
                ? "monthly"
                : "custom",
      publication_version: 1,
      source_window_days: days,
      time_zone: "UTC",
      window_start: periodStart.toISOString(),
      window_end: periodEnd.toISOString(),
      status: "running",
      call_ids: callIds,
      call_count: callIds.length,

      previous_report_id: previousReport?.id ?? null,
      input,
      ...(requestKey ? { request_key: requestKey } : {}),
    })
    .select("id")
    .single();
  if (insertError || !row)
    return json({ error: insertError?.message ?? "Could not start report" }, 500);

  const { error: updateError } = await admin
    .from("coaching_reports")
    .update({
      status: "completed",
      report,
      model: "verified-counts",
      tokens_in: 0,
      tokens_out: 0,
      cost_usd: 0,
      completed_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (updateError) {
    await admin
      .from("coaching_reports")
      .update({ status: "failed", error_message: "The brief could not be saved." })
      .eq("id", row.id);
    return json({ error: "The brief could not be saved." }, 500);
  }
  const { error: deliveryQueueError } = await admin.rpc("queue_coaching_report_delivery", {
    p_report: row.id,
  });
  if (deliveryQueueError) console.error("[coaching-report] delivery queue failed", row.id);
  return json({ ok: true, report_id: row.id, report, call_count: callIds.length, period });
});
