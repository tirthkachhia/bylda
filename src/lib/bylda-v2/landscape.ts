import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { behaviorKeys, type BehaviorKey, type Fingerprint, type Measurement } from "./types";
import type { SourceMeasurement } from "./development-service";
export type Landscape = {
  behavior: BehaviorKey;
  label: string;
  definitionId: string;
  definitionVersion: number;
  current: SourceMeasurement;
  previous: SourceMeasurement;
  comparable: boolean;
  limitation: string;
};
export function landscapeQuery(org: string, rep: string | null, days = 30) {
  return queryOptions({
    queryKey: ["v2-landscape", org, rep, days],
    enabled: !!org,
    queryFn: async ({ signal }): Promise<Landscape[]> => {
      const until = new Date(),
        since = new Date(until.getTime() - days * 86400000);
      // The approved mapping and sample gates are authoritative on the server.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .rpc("coaching_behavior_landscape", {
          p_org: org,
          p_since: since.toISOString(),
          p_until: until.toISOString(),
          p_rep: rep,
        })
        .abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Behavior measurements are unavailable.");
      return data;
    },
  });
}
export function landscapeFingerprint(
  rows: Array<{ behavior: BehaviorKey; current: Measurement & { rateAvailable: boolean } }> = [],
): Fingerprint {
  return Object.fromEntries(
    behaviorKeys.map((key) => {
      const sample = rows.find((r) => r.behavior === key)?.current;
      return [key, sample?.rateAvailable && sample.eligible > 0 ? sample : null];
    }),
  ) as Fingerprint;
}
