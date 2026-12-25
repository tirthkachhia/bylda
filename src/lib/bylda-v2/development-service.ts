import { behaviorLabels } from "./types";
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ActionOutcomeError } from "./action-error";
import type { FocusEvidence } from "./focus-review";
import type { BehaviorKey, DevelopmentObjective, Measurement } from "./types";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const uncertainWrites = new Set<string>();
export type ApprovedBehavior = {
  id: string;
  behavior_key: BehaviorKey;
  version: number;
  label: string;
  definition: string;
  source_family: string;
  source_stages: string[];
  minimum_events: number;
  minimum_calls: number;
};
export type SourceMeasurement = Measurement & {
  definitionId?: string;
  definitionVersion?: number;
  sampleAdequate?: boolean;
  cohortIds?: string[];
  eventIds: string[];
  calls: number;
  contextKeys: string[];
  rateAvailable: boolean;
};
export type LiveObjective = Omit<DevelopmentObjective, "baseline" | "followUp"> & {
  definitionId: string;
  baseline: SourceMeasurement;
  followUp: SourceMeasurement | null;
  scope: "authorized_cohort" | "personal_projection";
  canManage: boolean;
  acknowledged: boolean;
  activeWindowEnd: string;
  result: {
    conclusion: string;
    limitation: string;
    baseline?: SourceMeasurement;
    followUp?: SourceMeasurement;
  } | null;
};
export const behaviorDefinitionsQuery = (org: string) =>
  queryOptions({
    queryKey: ["behavior-definitions", org],
    queryFn: async ({ signal }): Promise<ApprovedBehavior[]> => {
      const { data, error } = await db
        .from("coaching_behavior_definitions")
        .select(
          "id,behavior_key,version,label,definition,source_family,source_stages,minimum_events,minimum_calls",
        )
        .eq("organization_id", org)
        .order("version", { ascending: false })
        .order("id")
        .abortSignal(signal);
      if (error) throw error;
      const latest = new Map<string, ApprovedBehavior>();
      for (const d of data ?? [])
        if (d.behavior_key !== "premature" && !latest.has(d.behavior_key))
          latest.set(
            d.behavior_key,
            d.source_family === "canonical"
              ? { ...d, label: behaviorLabels[d.behavior_key as BehaviorKey] }
              : d,
          );
      return [...latest.values()];
    },
  });
export async function loadObjectives(
  org: string,
  offset: number,
  signal: AbortSignal,
): Promise<LiveObjective[]> {
  const { data, error } = await db
    .rpc("list_coaching_objectives", { p_org: org, p_offset: offset })
    .abortSignal(signal);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Objectives are unavailable.");
  // A completed manager review is frozen. Later calls belong to a new observation window.
  return data.map((o: LiveObjective) =>
    o.status === "completed" && o.scope === "authorized_cohort" && o.result?.followUp
      ? { ...o, followUp: o.result.followUp }
      : o,
  );
}
export async function loadFocusEvidence(
  org: string,
  id: string,
  signal: AbortSignal,
): Promise<FocusEvidence | null> {
  const { data, error } = await db
    .rpc("coaching_focus_evidence", { p_org: org, p_objective: id })
    .abortSignal(signal);
  if (error) throw error;
  if (!data) return null;
  if (
    data.id !== id ||
    !data.windows?.baseline ||
    !data.baseline?.eventIds ||
    typeof data.definition !== "string"
  )
    throw new Error("The saved evidence could not be verified.");
  return data;
}
export async function previewObjective(
  org: string,
  definitionId: string,
  participants: string[],
): Promise<SourceMeasurement> {
  const { data, error } = await db.rpc("preview_coaching_objective", {
    p_org: org,
    p_definition: definitionId,
    p_reps: participants,
  });
  if (error) throw error;
  return data;
}
export async function checkCoachingWrite<T = LiveObjective>(
  org: string,
  key: string,
): Promise<{ status: "success"; result: T } | null> {
  const { data, error } = await db.rpc("coaching_action_status", { p_org: org, p_key: key });
  if (error) throw error;
  return data;
}
/** Do not replace the key after a transport failure: reconcile it, then replay the same request. */
export async function coachingWrite<T>(
  name: string,
  args: Record<string, unknown>,
  org: string,
  key: string,
): Promise<T> {
  const attempt = `${org}:${key}`;
  if (uncertainWrites.has(attempt)) {
    try {
      const receipt = await checkCoachingWrite<T>(org, key);
      if (receipt?.status === "success") {
        uncertainWrites.delete(attempt);
        return receipt.result;
      }
    } catch {
      throw new ActionOutcomeError(
        "uncertain",
        "Original action status is still unavailable. Keep its original key and check again before retrying.",
      );
    }
  }
  let response;
  try {
    response = await db.rpc(name, args);
  } catch (error) {
    response = { data: null, error };
  }
  const { data, error } = response;
  if (!error) {
    uncertainWrites.delete(attempt);
    return data as T;
  }
  const code = typeof error.code === "string" ? error.code : "";
  if (/^(22|23|40|42|55|P000[12]|PGRST)/.test(code)) {
    uncertainWrites.delete(attempt);
    throw new ActionOutcomeError("failed", error.message ?? "The action was rejected.");
  }
  try {
    const receipt = await checkCoachingWrite<T>(org, key);
    if (receipt?.status === "success") {
      uncertainWrites.delete(attempt);
      return receipt.result;
    }
  } catch {
    /* A status read can also be interrupted. The outcome stays uncertain. */
  }
  uncertainWrites.add(attempt);
  throw new ActionOutcomeError(
    "uncertain",
    "The response was interrupted. Check the original action status before retrying; keep its original key.",
  );
}
export function saveLiveObjective(
  org: string,
  id: string,
  version: number,
  input: Record<string, unknown>,
  key: string,
) {
  return coachingWrite<LiveObjective>(
    "save_coaching_objective",
    { p_org: org, p_id: id, p_version: version, p_input: input, p_key: key },
    org,
    key,
  );
}
export function acknowledgeObjective(org: string, objective: LiveObjective, key: string) {
  return coachingWrite<LiveObjective>(
    "acknowledge_coaching_objective",
    { p_org: org, p_id: objective.id, p_version: objective.version, p_key: key },
    org,
    key,
  );
}
