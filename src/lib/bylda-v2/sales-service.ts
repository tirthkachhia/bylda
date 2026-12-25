import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { salesSchema } from "./sales";
export const salesDb = () => db;
type Scope = {
  version?: number;
  days?: number;
  rep?: string | null;
  call?: string;
  focus?: string;
  report?: string;
};
// Regenerate the Supabase client after the additive migration.
const db = supabase as unknown as {
  rpc: (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }> & {
    abortSignal: (
      signal: AbortSignal,
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
  };
};
export function useSales(
  c: { organizationId: string; userId: string; manager: boolean; representativeId: string | null },
  s: Scope,
  enabled = true,
) {
  const args = {
    p_org: c.organizationId,
    p_days: s.days ?? 60,
    p_rep: c.manager ? s.rep || null : c.representativeId,
    p_call: s.call ?? null,
    p_focus: s.focus ?? null,
    p_report: s.report ?? null,
  };
  return useQuery({
    queryKey: ["sales-evidence", c.organizationId, c.userId, args, s.version],
    enabled: enabled && !!c.organizationId && (c.manager || !!c.representativeId),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const res = await db.rpc("coaching_sales_evidence", args).abortSignal(signal);
      if (res.error) throw new Error(res.error.message);
      return salesSchema.parse(res.data);
    },
  });
}
export async function saveLink(
  org: string,
  call: string,
  previous: string | null,
  provider: string | null,
  external: string,
  meeting: string,
) {
  const { error } = await db.rpc("link_coaching_sale", {
    p_org: org,
    p_call: call,
    p_previous: previous,
    p_provider: provider,
    p_external: external.trim(),
    p_meeting: meeting.trim() || null,
  });
  if (error) throw new Error(error.message);
}
