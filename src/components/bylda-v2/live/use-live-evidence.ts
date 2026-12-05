import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { workspaceIntelligenceQuery, summarizeWorkspace } from "@/lib/coaching/intelligence";
import { behaviorFeedbackQuery } from "@/lib/coaching/behavior";
import { disputesQuery, excludedDisputeEvents } from "@/lib/coaching/disputes";
import { coachingPreferencesQuery } from "@/lib/coaching/preferences";
import { isAskUuid } from "../../../../supabase/functions/_shared/coaching/ask-context";
export function useLiveEvidence() {
  const { service, location, sourceFilter } = useWorkspace(),
    c = service.context!;
  const [now] = useState(Date.now),
    preferences = useQuery(coachingPreferencesQuery(c.organizationId));
  const since = new Date(
    now - (sourceFilter?.days ?? preferences.data?.history_days ?? 60) * 86400000,
  ).toISOString();
  const q = useQuery(workspaceIntelligenceQuery(c.organizationId, since));
  const feedback = useQuery(behaviorFeedbackQuery(q.data?.events.map((e) => e.id) ?? [])),
    disputes = useQuery(disputesQuery(c.organizationId));
  const excluded = excludedDisputeEvents(disputes.data ?? []);
  const selectedRep =
    c.manager && location.area === "intelligence" && isAskUuid(location.id)
      ? location.id
      : c.manager
        ? (sourceFilter?.repId ?? null)
        : c.representativeId;
  const runs = q.data?.runs.filter((r) => !selectedRep || r.rep_id === selectedRep) ?? [];
  const byRun = new Map(runs.map((r) => [r.id, r]));
  const calls = q.data?.calls.filter((x) => !selectedRep || x.rep_id === selectedRep) ?? [];
  const data = q.data
    ? {
        ...q.data,
        calls,
        runs,
        events: q.data.events.filter(
          (e) =>
            byRun.has(e.run_id) &&
            !excluded.has(e.id) &&
            byRun.get(e.run_id)?.analysis.coverage.complete === true &&
            (preferences.data?.confidence_floor === "high"
              ? e.assessment.confidence === "high"
              : ["medium", "high"].includes(e.assessment.confidence)),
        ),
      }
    : null;
  const summary = data ? summarizeWorkspace(data, feedback.data ?? [], now) : null;
  return {
    q,
    preferences,
    feedback,
    disputes,
    data,
    summary,
    since,
    pending:
      q.isPending ||
      preferences.isPending ||
      disputes.isPending ||
      ((q.data?.events.length ?? 0) > 0 && feedback.isPending),
    error: q.error ?? preferences.error ?? disputes.error ?? feedback.error,
    retry: () =>
      Promise.all([
        q.refetch(),
        preferences.refetch(),
        disputes.refetch(),
        ...(q.data?.events.length ? [feedback.refetch()] : []),
      ]),
  };
}
