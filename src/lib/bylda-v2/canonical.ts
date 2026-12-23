import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { invokeEdge } from "@/lib/invokeEdge";
import type { Evidence } from "@/lib/coaching/behavior";
import type { BehaviorKey, Measurement } from "./types";
import type { Landscape } from "./landscape";
// The generated schema predates the canonical migration.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
export type CanonicalProfile = {
  callId: string;
  reviewState?: "complete" | "partial" | "processing" | "failed" | "unmeasured";
  runId: string | null;
  rows: Landscape[];
  status: string | null;
  jobActive?: boolean;
  ruleVersion: string;
};
export function canonicalJobActive(profile?: CanonicalProfile) {
  return profile?.jobActive ?? ["processing", "queued"].includes(profile?.status ?? "");
}
export type CanonicalObservation = {
  id: string;
  organization_id: string;
  run_id: string;
  call_id: string;
  rep_id: string | null;
  behavior_key: BehaviorKey;
  anchor: number;
  observed: boolean;
  stage: string;
  opportunity: string;
  explanation: string;
  confidence: string;
  evidence: { context: Evidence[]; rep: Evidence[]; buyer: Evidence[] };
  call_occurred_at: string;
  rule_version: string;
};
export type CanonicalRun = {
  id: string;
  call_id: string;
  rule_version: string;
  completed_at: string;
  coverage: { complete: boolean; analyzed_turns: number; withheld: number };
  source_snapshot: {
    transcript_text: string;
    structured_turns: unknown[] | null;
    resolved_turns: Evidence[];
    audio_path: string | null;
  };
};
export type CanonicalExample = {
  id: string;
  run_id: string;
  anchor: number;
  title: string;
  rep_id: string | null;
  rep_name: string | null;
  duration: number | null;
  disposition: string | null;
  occurred_at: string;
  opportunity: string;
  explanation: string;
  observations: number;
};
export type CanonicalExplorerRow = {
  behavior: BehaviorKey;
  current: Measurement & { calls: number; rateAvailable: boolean; sampleAdequate?: boolean };
  previous: Measurement & { calls: number; rateAvailable: boolean; sampleAdequate?: boolean };
  comparable: boolean;
  observedCalls: number;
  recurring: boolean;
  spread: Array<{
    rep_id: string;
    name: string;
    observed: number;
    eligible: number;
    calls: number;
  }>;
  outcomes: Array<{ observed: boolean; outcome: string; calls: number }>;
  examples: CanonicalExample[];
};
export type CanonicalExplorer = {
  rows: CanonicalExplorerRow[];
  totalCalls: number;
  eligibleCalls: number;
  sequenceCalls: number;
  ruleVersion: string;
  period: Landscape["current"]["period"];
};
export type ExplorerScope = {
  until?: string;
  days?: number;
  repId?: string | null;
  search?: string;
  outcome?: string | null;
  callIds?: string[];
};
export function canonicalExplorerQuery(org: string, scope: ExplorerScope = {}) {
  return queryOptions({
    queryKey: ["canonical-explorer", org, scope],
    enabled: !!org,
    queryFn: async ({ signal }): Promise<CanonicalExplorer> => {
      const until = scope.until ? new Date(scope.until) : new Date(),
        since = new Date(until.getTime() - (scope.days ?? 60) * 86400000);
      const { data, error } = await db
        .rpc("coaching_canonical_explorer", {
          p_org: org,
          p_since: since.toISOString(),
          p_until: until.toISOString(),
          p_rep: scope.repId ?? null,
          p_search: scope.search ?? "",
          p_outcome: scope.outcome ?? null,
          p_calls: scope.callIds ?? null,
        })
        .abortSignal(signal);
      if (error) throw error;
      if (!data || !Array.isArray(data.rows))
        throw new Error("Behavioral metrics are unavailable.");
      return data;
    },
  });
}
export function canonicalProfilesQuery(org: string, callIds: string[]) {
  const ids = [...new Set(callIds)].sort();
  return queryOptions({
    queryKey: ["canonical-call-profiles", org, ids],
    enabled: !!org && ids.length > 0,
    queryFn: async ({ signal }): Promise<CanonicalProfile[]> => {
      const batches = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
        ids.slice(i * 100, (i + 1) * 100),
      );
      const results = await Promise.all(
        batches.map(async (batch) => {
          const { data, error } = await db
            .rpc("coaching_canonical_call_profiles", { p_org: org, p_calls: batch })
            .abortSignal(signal);
          if (error) throw error;
          if (!Array.isArray(data)) throw new Error("Canonical fingerprints are unavailable.");
          return data as CanonicalProfile[];
        }),
      );
      return results.flat();
    },
    refetchInterval: (query) =>
      query.state.data?.some((profile) => ["queued", "processing"].includes(profile.status ?? ""))
        ? 5000
        : false,
  });
}
export function canonicalObservationsQuery(
  org: string,
  options: {
    // Refresh the current observations when the profile publishes a new run.
    // Retained citation reads use canonicalRunQuery and their original run ID.
    revision?: string | null;
    callIds?: string[];
    since?: string;
    until?: string;
    repId?: string | null;
    behavior?: BehaviorKey;
    search?: string;
    outcome?: string | null;
  },
) {
  const ids = options.callIds ? [...new Set(options.callIds)].sort() : null;
  const batches = ids
    ? Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
        ids.slice(i * 100, (i + 1) * 100),
      )
    : [null];
  return {
    queryKey: ["canonical-observations", org, options],
    initialPageParam: { batch: 0, offset: 0 },
    queryFn: async ({
      pageParam,
      signal,
    }: {
      pageParam: { batch: number; offset: number };
      signal: AbortSignal;
    }): Promise<{
      items: CanonicalObservation[];
      total: number;
      next: { batch: number; offset: number } | null;
    }> => {
      const { data, error } = await db
        .rpc("read_coaching_canonical_sources", {
          p_org: org,
          p_calls: batches[pageParam.batch],
          p_since: options.since ?? null,
          p_until: options.until ?? null,
          p_rep: options.repId ?? null,
          p_offset: pageParam.offset,
          p_behavior: options.behavior ?? null,
          p_search: options.search ?? "",
          p_outcome: options.outcome ?? null,
        })
        .abortSignal(signal);
      if (error) throw error;
      if (!data || !Array.isArray(data.items))
        throw new Error("Canonical sources are unavailable.");
      return {
        ...data,
        next:
          data.nextOffset != null
            ? { batch: pageParam.batch, offset: data.nextOffset }
            : pageParam.batch + 1 < batches.length
              ? { batch: pageParam.batch + 1, offset: 0 }
              : null,
      };
    },
    getNextPageParam: (page: { next: { batch: number; offset: number } | null }) =>
      page.next ?? undefined,
    enabled: !!org && (!options.callIds || options.callIds.length > 0),
  };
}
export function canonicalRunQuery(org: string, callId: string, runId: string | null) {
  return queryOptions({
    queryKey: ["canonical-source", org, callId, runId],
    enabled: !!org && !!callId && !!runId,
    queryFn: async ({ signal }): Promise<CanonicalRun | null> => {
      const { data, error } = await db
        .from("coaching_canonical_runs")
        .select("id,call_id,rule_version,completed_at,coverage,source_snapshot")
        .eq("organization_id", org)
        .eq("call_id", callId)
        .eq("id", runId)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}
export async function queueCanonicalAnalysis(callId: string) {
  return invokeEdge(
    "coaching-rescore",
    { call_id: callId, mode: "canonical" },
    { retries: 0, timeoutMs: 30000 },
  );
}
export type CanonicalDispute = {
  id: string;
  event_id: string;
  reason: string;
  status: string;
  resolution: string | null;
  event: { behavior_key: BehaviorKey; call_id: string };
};
export function canonicalDisputesQuery(org: string, callId: string) {
  return queryOptions({
    queryKey: ["canonical-disputes", org, callId],
    enabled: !!org && !!callId,
    queryFn: async (): Promise<CanonicalDispute[]> => {
      const { data, error } = await db
        .from("coaching_canonical_disputes")
        .select(
          "id,event_id,reason,status,resolution,event:coaching_canonical_observations!inner(behavior_key,call_id)",
        )
        .eq("organization_id", org)
        .eq("event.call_id", callId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });
}
export async function reviewCanonicalObservation(
  org: string,
  event: string,
  reason: string,
  status = "open",
  dispute: string | null = null,
) {
  const { data, error } = await db.rpc("review_coaching_canonical", {
    p_org: org,
    p_event: event,
    p_reason: reason,
    p_status: status,
    p_dispute: dispute,
  });
  if (error) throw error;
  return data;
}
