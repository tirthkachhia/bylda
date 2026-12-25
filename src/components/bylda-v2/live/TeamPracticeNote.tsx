import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { teamPracticeNote } from "../../../../supabase/functions/_shared/coaching/sales-context";
import type { CanonicalKey } from "../../../../supabase/functions/_shared/coaching/canonical-behaviors";

export function TeamPracticeNote({
  org,
  user,
  skill,
}: {
  org: string;
  user: string;
  skill: CanonicalKey;
}) {
  const result = useQuery({
    queryKey: ["sales-context", org, user, "practice", skill],
    enabled: !!org && !!user,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      // Only owners and managers with verified sessions can read this table.
      // Keep notes out of the observation, exports, and general call cache.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("sales_context_versions")
        .select("version,enabled:context->enabled,playbook:context->playbook")
        .eq("organization_id", org)
        .order("version", { ascending: false })
        .limit(1)
        .abortSignal(signal)
        .maybeSingle();
      if (error || data?.enabled !== true || typeof data.playbook !== "string") return null;
      const note = teamPracticeNote(data.playbook, skill);
      return note ? { note, version: data.version } : null;
    },
  });
  if (!result.data || result.isFetching || result.isError) return null;
  return (
    <details className="b2-team-reference">
      <summary>Current playbook · v{result.data.version}</summary>
      <p style={{ overflowWrap: "anywhere" }}>{result.data.note}</p>
      <p className="b2-meta">
        For team practice. Changes here leave the original call assessment intact.
      </p>
    </details>
  );
}
