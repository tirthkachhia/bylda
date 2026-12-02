import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
// Generated types are refreshed when the migration is deployed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
export type BehaviorDispute = {
  id: string;
  event_id: string;
  call_id: string;
  rep_id: string | null;
  opened_by: string;
  status: "open" | "under_review" | "upheld" | "corrected";
  reason: string;
  resolution: string;
  version: number;
  created_at: string;
};
export const disputesQuery = (org: string, callId?: string) =>
  queryOptions({
    queryKey: ["coaching-disputes", org, callId ?? ""],
    enabled: !!org,
    queryFn: async (): Promise<BehaviorDispute[]> => {
      const rows: BehaviorDispute[] = [];
      for (let offset = 0; ; offset += 500) {
        let q = db
          .from("coaching_behavior_disputes")
          .select(
            "id,event_id,call_id,rep_id,opened_by,status,reason,resolution,version,created_at",
          )
          .eq("organization_id", org);
        if (callId) q = q.eq("call_id", callId);
        const { data, error } = await q
          .order("created_at", { ascending: false })
          .order("id")
          .range(offset, offset + 499);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error("Dispute review could not load.");
        rows.push(...data);
        if (data.length < 500) return rows;
      }
    },
  });
export async function openDispute(eventId: string, reason: string) {
  const { data, error } = await db.rpc("open_coaching_dispute", {
    p_event: eventId,
    p_reason: reason.trim(),
  });
  if (error) throw error;
  return data as BehaviorDispute;
}
export async function resolveDispute(
  dispute: BehaviorDispute,
  status: BehaviorDispute["status"],
  resolution: string,
) {
  const { data, error } = await db.rpc("review_coaching_dispute", {
    p_id: dispute.id,
    p_version: dispute.version,
    p_status: status,
    p_resolution: resolution.trim(),
  });
  if (error) throw error;
  return data as BehaviorDispute;
}
export function excludedDisputeEvents(disputes: BehaviorDispute[]) {
  return new Set(disputes.filter((d) => d.status !== "upheld").map((d) => d.event_id));
}
