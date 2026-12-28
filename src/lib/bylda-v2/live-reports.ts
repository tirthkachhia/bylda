import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { RepReportRow } from "@/lib/coaching/types";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const projection =
  "id,rep_id,period_start,period_end,trigger,status,error_message,call_count,playbook_version_id,report,adherence:input->adherence,drill_guideline_id,previous_report_id,delivered_at,created_at,completed_at,publication_version,publication_cadence,time_zone,window_start,window_end";
// Archive pages need only the headline. Keep evidence and individual call
// reviews in the scoped detail query, shared by the reader and intent preload.
const summary =
  "id,rep_id,period_start,period_end,status,error_message,call_count,publication_version,publication_cadence,headline:report->>headline";
type ReportSummary = Pick<
  RepReportRow,
  | "id"
  | "rep_id"
  | "period_start"
  | "period_end"
  | "status"
  | "error_message"
  | "call_count"
  | "publication_version"
  | "publication_cadence"
> & { headline: string | null };

export const liveReportQuery = (org: string, id: string, repId: string | null, userId: string) =>
  queryOptions({
    queryKey: ["v2-report", org, id, repId, userId],
    enabled: !!org && !!id,
    queryFn: async ({ signal }): Promise<RepReportRow | null> => {
      let q = db
        .from("coaching_reports")
        .select(projection)
        .eq("organization_id", org)
        .eq("id", id);
      if (repId) q = q.eq("rep_id", repId);
      const { data, error } = await q.abortSignal(signal).maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
  });
export async function loadReportPage(
  org: string,
  repId: string | null,
  offset: number,
  signal: AbortSignal,
) {
  let q = db
    .from("coaching_reports")
    .select(summary, { count: "exact" })
    .eq("organization_id", org);
  if (repId) q = q.eq("rep_id", repId);
  const { data, error, count } = await q
    .order("created_at", { ascending: false })
    .order("id")
    .range(offset, offset + 50)
    .abortSignal(signal);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Report archive could not load.");
  return {
    reports: data.slice(0, 50) as ReportSummary[],
    total: count as number | null,
    nextOffset: data.length > 50 ? offset + 50 : null,
  };
}
