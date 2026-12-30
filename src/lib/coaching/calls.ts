import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { guestStore } from "@/lib/guest";
const isGuest = () => guestStore.get().isGuest;
import { screeningOnly } from "../../../supabase/functions/_shared/coaching/processing-state";
import { validSourceSeconds } from "./source-navigation";

/** Insight row for one call, as read by the coaching page. */
export type CallInsight = {
  id: string;
  summary: string | null;
  sales_profile: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vertical_insights: Record<string, any> | null;
};

/** A call row hydrated with its contact, deal, transcript, and insight. */
export type CoachingCall = {
  id: string;
  rep_id: string | null;
  contact_id: string | null;
  lead_id: string | null;
  provider: string | null;
  direction: string;
  status: string;
  duration: number | null;
  disposition: string | null;
  started_at: string | null;
  created_at: string;
  /** Persisted stage, with screened shown for reviewed non-conversations. */
  coaching_stage: string | null;
  coaching_updated_at?: string | null;
  coaching_error: string | null;
  /** From calls.metadata.audio_path: the recording in the call-audio bucket, if uploaded. */
  audio_path: string | null;
  recording_url?: string | null;
  repName?: string;
  dealStage?: string | null;
  dealValue?: number | null;
  contactName: string;
  company: string;
  dealName: string | null;
  transcript: string | null;
  hasTranscriptRecord?: boolean;
  segments: unknown[];
  insight: CallInsight | null;
};

export type TranscriptLine = {
  key: string;
  time: string;
  speaker: string;
  text: string;
  /** Present only for speaker-labeled calls. */
  tone?: { label: string; note: string };
  overlap?: boolean;
};

export function formatDuration(seconds: number | null) {
  if (!validSourceSeconds(seconds)) return "—";
  seconds = Math.floor(seconds);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatWhen(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Unknown time";
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    ...(dateOnly ? { timeZone: "UTC" } : { hour: "numeric", minute: "2-digit" }),
  }).format(new Date(value));
}

export function formatCallTime(call: Pick<CoachingCall, "started_at" | "created_at">) {
  return call.started_at ? formatWhen(call.started_at) : "Uploaded " + formatWhen(call.created_at);
}

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

/** Speaker segments as display lines; falls back to the raw transcript as one line. */
export function segmentLines(call: Pick<CoachingCall, "id" | "segments" | "transcript">) {
  const parsed = call.segments
    .map((raw, index) => {
      const item = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const text = String(item.transcript ?? item.text ?? "").trim();
      if (!text) return null;
      const rawSeconds = item.startTime ?? item.start_time ?? item.start;
      const seconds =
        typeof rawSeconds === "number"
          ? rawSeconds
          : typeof rawSeconds === "string" && rawSeconds.trim()
            ? Number(rawSeconds)
            : NaN;
      const channel = String(item.speaker ?? item.mediaChannel ?? item.channel ?? "Call");
      const toneRaw = item.tone as { label?: unknown; note?: unknown } | undefined;
      const tone =
        toneRaw && typeof toneRaw.label === "string"
          ? { label: toneRaw.label, note: typeof toneRaw.note === "string" ? toneRaw.note : "" }
          : undefined;
      const line: TranscriptLine = {
        key: `${index}-${seconds}`,
        time: formatDuration(validSourceSeconds(seconds) ? Math.floor(seconds) : null),
        speaker: channel === "1" ? "Agent" : channel === "2" ? "Contact" : channel,
        text,
      };
      if (tone) line.tone = tone;
      if (item.overlap === true) line.overlap = true;
      return line;
    })
    .filter(Boolean) as TranscriptLine[];
  return parsed.length
    ? parsed
    : call.transcript
      ? [{ key: call.id, time: "—", speaker: "Call", text: call.transcript }]
      : [];
}

export type CallsScope = {
  organizationId: string;
  repId: string | null;
  since: string | null;
  search?: string;
  outcome?: string | null;
  oldestFirst?: boolean;
  review?: { until: string; behavior?: string; result: string; order: string };
};
export type CoachingCallsPage = {
  calls: CoachingCall[];
  total: number | null;
  nextOffset: number | null;
};
// The generated database schema predates the coaching migrations.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const CALL_SELECT =
  "id,rep_id,contact_id,lead_id,provider,direction,status,duration,disposition,started_at,created_at,metadata,recording_url";

async function hydrateCalls(
  organizationId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rows: any[],
  signal?: AbortSignal,
): Promise<CoachingCall[]> {
  if (!rows.length) return [];
  const ids = rows.map((c) => c.id),
    contactIds = [...new Set(rows.map((c) => c.contact_id).filter(Boolean))],
    leadIds = [...new Set(rows.map((c) => c.lead_id).filter(Boolean))],
    repIds = [...new Set(rows.map((c) => c.rep_id).filter(Boolean))];
  const queries = [
    contactIds.length
      ? db
          .from("contacts")
          .select("id,first_name,last_name,company")
          .eq("org_id", organizationId)
          .in("id", contactIds)
      : { data: [] },
    leadIds.length
      ? db
          .from("leads")
          .select("id,name,stage,value")
          .eq("organization_id", organizationId)
          .in("id", leadIds)
      : { data: [] },
    repIds.length
      ? db.from("reps").select("id,name").eq("organization_id", organizationId).in("id", repIds)
      : { data: [] },
    db
      .from("call_transcripts")
      .select("call_id,transcript_text,speaker_segments")
      .eq("organization_id", organizationId)
      .in("call_id", ids),
    db
      .from("call_insights")
      .select("id,call_id,summary,sales_profile,vertical_insights")
      .eq("organization_id", organizationId)
      .in("call_id", ids),
  ];
  const [contacts, leads, reps, transcripts, insights] = await Promise.all(
    queries.map((q) => (signal && typeof q.abortSignal === "function" ? q.abortSignal(signal) : q)),
  );
  signal?.throwIfAborted();
  for (const result of [contacts, leads, reps, transcripts, insights])
    if (result.error) throw result.error;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type JoinedRow = Record<string, any>;
  const index = (data: JoinedRow[], key: string) =>
    new Map<string, JoinedRow>(data.map((row) => [row[key], row]));
  const c = index(contacts.data ?? [], "id"),
    l = index(leads.data ?? [], "id"),
    r = index(reps.data ?? [], "id"),
    t = index(transcripts.data ?? [], "call_id"),
    i = index(insights.data ?? [], "call_id");
  return rows.map(({ metadata, ...row }) => ({
    ...row,
    coaching_stage:
      !t.has(row.id) &&
      !i.has(row.id) &&
      screeningOnly(metadata?.coaching_stage, metadata?.audio_review)
        ? "screened"
        : typeof metadata?.coaching_stage === "string"
          ? metadata.coaching_stage
          : null,
    coaching_updated_at:
      typeof metadata?.coaching_updated_at === "string" ? metadata.coaching_updated_at : null,
    coaching_error: typeof metadata?.coaching_error === "string" ? metadata.coaching_error : null,
    audio_path: typeof metadata?.audio_path === "string" ? metadata.audio_path : null,
    contactName:
      [c.get(row.contact_id)?.first_name, c.get(row.contact_id)?.last_name]
        .filter(Boolean)
        .join(" ") ||
      c.get(row.contact_id)?.company ||
      "",
    company: c.get(row.contact_id)?.company || "No company",
    repName: r.get(row.rep_id)?.name || "Unassigned rep",
    dealName: l.get(row.lead_id)?.name ?? null,
    dealStage: l.get(row.lead_id)?.stage ?? null,
    dealValue:
      typeof l.get(row.lead_id)?.value === "number" ? (l.get(row.lead_id)?.value ?? null) : null,
    transcript: t.get(row.id)?.transcript_text ?? null,
    hasTranscriptRecord: t.has(row.id),
    segments: Array.isArray(t.get(row.id)?.speaker_segments)
      ? (t.get(row.id)?.speaker_segments ?? [])
      : [],
    insight: i.get(row.id) ?? null,
  }));
}

function reviewFilters(scope: CallsScope, review: NonNullable<CallsScope["review"]>) {
  return {
    p_org: scope.organizationId,
    p_since: scope.since,
    p_until: review.until,
    p_rep: scope.repId,
    p_behavior: review.behavior ?? null,
    p_result: review.result,
    p_search: scope.search?.trim() ?? "",
  };
}

export function reviewOutcomesQuery(
  scope: CallsScope & { review: NonNullable<CallsScope["review"]> },
) {
  const filters = reviewFilters(scope, scope.review);
  return queryOptions({
    queryKey: ["v2-review-outcomes", filters],
    queryFn: async ({ signal }): Promise<string[]> => {
      const { data, error } = await db.rpc("coaching_review_outcomes", filters).abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Call outcomes are unavailable.");
      return data;
    },
  });
}

export async function loadCoachingCallsPage(
  scope: CallsScope,
  offset = 0,
  signal?: AbortSignal,
): Promise<CoachingCallsPage> {
  signal?.throwIfAborted();
  if (!scope.organizationId || isGuest()) return { calls: [], total: 0, nextOffset: null };
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid call page.");
  const search = scope.search?.trim() ?? "";
  if (search.length > 200) throw new Error("Search is limited to 200 characters.");
  let query = scope.review
    ? db
        .rpc(
          "coaching_review_calls",
          {
            ...reviewFilters(scope, scope.review),
            p_order: scope.review.order,
            p_outcome: scope.outcome ?? null,
          },
          { count: "exact" },
        )
        .select(CALL_SELECT)
    : search
      ? db
          .rpc(
            "coaching_search_calls",
            { p_org: scope.organizationId, p_query: search },
            { count: "exact" },
          )
          .select(CALL_SELECT)
      : db.from("calls").select(CALL_SELECT, { count: "exact" });
  query = query.eq("organization_id", scope.organizationId);
  if (signal) query = query.abortSignal(signal);
  if (scope.repId) query = query.eq("rep_id", scope.repId);
  if (scope.outcome) query = query.eq("disposition", scope.outcome);
  if (scope.since) {
    if (!Number.isFinite(Date.parse(scope.since))) throw new Error("Invalid call date range.");
    const since = new Date(scope.since).toISOString();
    query = query.or(`started_at.gte.${since},and(started_at.is.null,created_at.gte.${since})`);
  }
  if (!scope.review)
    query = query.order("created_at", { ascending: scope.oldestFirst === true }).order("id");
  const { data, error, count } = await query.range(offset, offset + 50);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Call data is unavailable.");
  return {
    calls: await hydrateCalls(scope.organizationId, data.slice(0, 50), signal),
    total: count ?? null,
    nextOffset: data.length > 50 ? offset + 50 : null,
  };
}

export const coachingCallQuery = (organizationId: string, callId: string | null, repId?: string) =>
  queryOptions({
    queryKey: repId
      ? ["coaching-call", organizationId, callId, repId]
      : ["coaching-call", organizationId, callId],
    enabled: !!organizationId && !!callId && !isGuest(),
    queryFn: async (context): Promise<CoachingCall | null> => {
      const signal = context?.signal;
      if (!organizationId || !callId) throw new Error("A workspace and source call are required.");
      let query = db
        .from("calls")
        .select(CALL_SELECT)
        .eq("organization_id", organizationId)
        .eq("id", callId);
      if (repId) query = query.eq("rep_id", repId);
      if (signal) query = query.abortSignal(signal);
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return (await hydrateCalls(organizationId, [data], signal))[0] ?? null;
    },
  });

/** Exact observed call counts for directory rows, without loading transcripts or grading reps. */
export const repCallCountsQuery = (organizationId: string, since: string) =>
  queryOptions({
    queryKey: ["figma-rep-call-counts", organizationId, since],
    enabled: !!organizationId && !isGuest(),
    queryFn: async (): Promise<Record<string, number>> => {
      if (!Number.isFinite(Date.parse(since))) throw new Error("Invalid call date range.");
      const counts: Record<string, number> = {};
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await db
          .from("calls")
          .select("id,rep_id")
          .eq("organization_id", organizationId)
          .or(`started_at.gte.${since},and(started_at.is.null,created_at.gte.${since})`)
          .order("id")
          .range(offset, offset + 499);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error("Call counts unavailable.");
        for (const row of data)
          if (typeof row.rep_id === "string") counts[row.rep_id] = (counts[row.rep_id] ?? 0) + 1;
        if (data.length < 500) return counts;
      }
    },
  });

function displayName(value: unknown) {
  return typeof value === "string" &&
    !/^(?:No company|Unknown|Uploaded recording|N\/A|CA[a-f\d]{20,})$|\.(?:wav|mp3|m4a|mp4|txt|ogg|aac|webm|flac)$/i.test(
      value.trim(),
    )
    ? value.trim()
    : "";
}
export function callTitle(call: CoachingCall) {
  const v = call.insight?.vertical_insights;
  // Older uploads lack structured buyer fields. Only reuse a name from an
  // explicit buyer role in the saved summary when it is also in the transcript.
  const summary = call.insight?.summary ?? "";
  const named = summary.match(
    /\b(?:called|spoke (?:to|with)|contacted|reached)\s+([A-Z][\p{L}'’-]+(?: [A-Z][\p{L}'’-]+)?)\s+(?:at|from|of|with)\s+([\p{Lu}\p{Ll}][\p{L}\d&'’-]*(?: (?:[A-Z][\p{L}\d&'’-]*|of|&)){0,5})/u,
  );
  const confirmed = (value?: string) =>
    value && call.transcript?.toLowerCase().includes(value.toLowerCase()) ? displayName(value) : "";
  const company =
    displayName(call.company) ||
    displayName(v?.prospect_company) ||
    displayName(v?.fields?.company) ||
    confirmed(named?.[2]);
  const name =
    displayName(call.contactName) ||
    displayName(v?.prospect_name) ||
    displayName(v?.fields?.contact_name) ||
    confirmed(named?.[1]);
  return (
    [...new Set([company, name].filter(Boolean))].join(" · ") ||
    displayName(call.dealName) ||
    "Call · " + formatCallTime(call)
  );
}
export function callOutcome(call: CoachingCall) {
  const end = call.insight?.vertical_insights?.behavior_analysis?.final_state;
  if (call.disposition) return call.disposition.replaceAll("_", " ");
  if (
    end?.evidence?.length &&
    typeof end.label === "string" &&
    ["rep_reported", "transcript_observed"].includes(end.verification)
  ) {
    return (
      end.label.replace(/\s*\(turn \d+\)/gi, "").replaceAll("_", " ") +
      (end.verification === "rep_reported" ? " · rep-reported" : " · on call")
    );
  }
  return "Unconfirmed";
}
