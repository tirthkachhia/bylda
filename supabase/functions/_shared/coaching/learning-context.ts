import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { loadRepFocus } from "./rep-focus.ts";
import { loadOutcomeSignal } from "./outcome-signal.ts";
import type { LearningSignals } from "./coaching-plan.ts";

// Only use IDs from the authorized call. Both RPCs are optional. Do not let
// reporting latency eat into a reserved canonical lease or block the base card.
export async function learningContext(
  admin: SupabaseClient,
  call: { id: string; organization_id: string; rep_id: string | null },
  version?: number,
  timeout = 1600,
): Promise<LearningSignals> {
  const empty = { focus: null, outcome: null };
  const { rep_id: rep, organization_id: org, id } = call;
  if (!rep) return empty;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const signals = Promise.all([
      loadRepFocus(admin, org, rep, id),
      version ? loadOutcomeSignal(admin, org, rep, id, version) : null,
    ]).then(([focus, outcome]) => ({ focus, outcome }));
    return await Promise.race([
      signals,
      new Promise<LearningSignals>((resolve) => {
        timer = setTimeout(() => resolve(empty), timeout);
      }),
    ]);
  } catch {
    return empty;
  } finally {
    clearTimeout(timer);
  }
}
