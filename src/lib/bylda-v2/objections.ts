import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

import type { ObjectionTopic } from "../../../supabase/functions/_shared/coaching/objection-window";

export type ObjectionReport = {
  start: string;
  end: string;
  calls: number;
  objections: number;
  pauses: number;
  medianPauseSeconds: number | null;
  talkShareCalls: number;
  medianTalkSharePct: number | null;
  interruptions: number;
  classified: number;
  knownBookings: number;
  booked: number;
  limitation: string;
  points: Array<{
    call_id: string;
    rep_id: string;
    run_id: string;
    first_anchor: number;
    classified: number;
    started_at: string;
    event_ids: string[];
    objections: number;
    interruptions: number;
    interrupted: boolean | null;
    pauses: number;
    pause_seconds: number | null;
    talk_share_pct: number | null;
    booked: boolean | null;
    outcome_ids: string[] | null;
  }>;
  cohorts: Array<{
    interrupted: boolean | null;
    calls: number;
    known: number;
    unknown: number;
    booked: number;
    booked_pct: number | null;
  }>;
  patterns: Array<{
    rep_id: string;
    topic: ObjectionTopic;
    objections: number;
    calls: number;
    missed_clarifications: number;
    interruptions: number;
    classified: number;
    overlap_count: number;
    verified_repeats: number;
    pauses: number;
    median_pause_seconds: number | null;
    sample_adequate: boolean;
    event_ids: string[];
  }>;
};
export type ObjectionProgress = {
  objectiveId: string;
  status: string;
  targetSeconds: number;
  acknowledgedAt: string | null;
  baselineChanged: boolean;
  before: ObjectionReport | null;
  after: ObjectionReport | null;
  limitation: string;
};

function read<T>(org: string, name: string, args: Record<string, string | null>) {
  return queryOptions({
    queryKey: ["objections", org, name, args],
    enabled: !!org,
    queryFn: async ({ signal }): Promise<T> => {
      // Generated schema predates the coaching RPCs.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .rpc(name, { p_org: org, ...args })
        .abortSignal(signal);
      if (error) throw error;
      if (!data) throw new Error("Objection evidence unavailable.");
      return data;
    },
  });
}
export const objectionReportQuery = (
  org: string,
  since: string,
  until: string,
  repId: string | null = null,
) =>
  read<ObjectionReport>(org, "coaching_objection_report", {
    p_since: since,
    p_until: until,
    p_rep: repId,
  });
export const objectionProgressQuery = (org: string, objectiveId: string) =>
  read<ObjectionProgress>(org, "coaching_objection_progress", { p_id: objectiveId });
