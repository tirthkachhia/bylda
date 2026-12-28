import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { canonicalRules, type CanonicalKey } from "./canonical-behaviors.ts";

export type OutcomeSignal = {
  skill: CanonicalKey;
  wins: number;
  total: number;
  comparisonWins: number;
  comparisonTotal: number;
};

export async function loadOutcomeSignal(
  admin: SupabaseClient,
  organizationId: string,
  repId: string,
  callId: string,
  version: number,
): Promise<OutcomeSignal | null> {
  if (!organizationId || !repId || !callId || !Number.isSafeInteger(version) || version < 1) {
    return null;
  }
  try {
    const { data, error } = await admin.rpc("coaching_outcome_signal", {
      p_org: organizationId,
      p_rep: repId,
      p_call: callId,
      p_version: version,
    });
    if (error || !data || typeof data !== "object" || Array.isArray(data)) return null;

    const { skill, wins, total, comparisonWins, comparisonTotal } = data as OutcomeSignal;
    if (
      !canonicalRules.some((rule) => rule.key === skill) ||
      ![wins, total, comparisonWins, comparisonTotal].every(Number.isSafeInteger) ||
      total < 12 ||
      comparisonTotal < 12 ||
      wins < 0 ||
      comparisonWins < 0 ||
      wins > total ||
      comparisonWins > comparisonTotal ||
      wins + comparisonWins < 3 ||
      total + comparisonTotal - wins - comparisonWins < 3 ||
      wins / total - comparisonWins / comparisonTotal < 0.15 - Number.EPSILON
    )
      return null;
    return { skill, wins, total, comparisonWins, comparisonTotal };
  } catch {
    // This optional signal must not make transcript-based coaching unavailable.
    return null;
  }
}
