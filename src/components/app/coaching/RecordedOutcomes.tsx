import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
export function RecordedOutcomes() {
  const { currentOrgId } = useAuth();
  return <ScopedRecordedOutcomes organizationId={currentOrgId ?? ""} legacyLinks />;
}

export function ScopedRecordedOutcomes({
  organizationId,
  repId,
  callId,
  legacyLinks = false,
}: {
  organizationId: string;
  repId?: string | null;
  callId?: string;
  legacyLinks?: boolean;
}) {
  const q = useQuery({
    queryKey: ["recorded-outcomes", organizationId, repId ?? null, callId ?? null],
    enabled: !!organizationId,
    queryFn: async (): Promise<
      {
        id: string;
        call_id: string;
        outcome: string;
        occurred_at: string;
        source_reference: string;
      }[]
    > => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let query = (supabase as any)
        .from("coaching_recorded_outcomes")
        .select(
          "id,call_id,outcome,occurred_at,source_reference" + (repId ? ",calls!inner(rep_id)" : ""),
        )
        .eq("organization_id", organizationId);
      if (repId) query = query.eq("calls.rep_id", repId);
      if (callId) query = query.eq("call_id", callId);
      const { data, error } = await query
        .order("occurred_at", { ascending: false })
        .order("id")
        .limit(1000);
      if (error) throw error;
      return data ?? [];
    },
  });
  if (callId && !q.data?.length && !q.error) return null;
  return (
    <section className="rounded-xl border p-4 space-y-3">
      <h2>Manager-recorded outcomes</h2>
      <p className="text-xs">
        {callId ? "Records for this call." : "Latest 1,000 imported records."} These business
        records are separate from transcript findings and do not establish cause and effect.
      </p>
      {q.error ? (
        <p role="alert">
          Outcome records could not load. <button onClick={() => void q.refetch()}>Retry</button>
        </p>
      ) : q.isPending ? (
        <p>Loading outcome records…</p>
      ) : q.data?.length ? (
        q.data.map((r) => (
          <p key={r.id} className="break-words text-sm">
            {callId ? (
              <strong>{r.outcome.replaceAll("_", " ")}</strong>
            ) : legacyLinks ? (
              <Link className="underline" to="/app/crm/calls" search={{ callId: r.call_id }}>
                {r.outcome.replaceAll("_", " ")}
              </Link>
            ) : (
              <a
                className="underline"
                href={`/app/v2?area=call&id=${encodeURIComponent(r.call_id)}`}
              >
                {r.outcome.replaceAll("_", " ")}
              </a>
            )}{" "}
            · {new Date(r.occurred_at).toLocaleDateString(undefined, { timeZone: "UTC" })} UTC ·{" "}
            {r.source_reference || "No source reference"}
          </p>
        ))
      ) : (
        <p className="text-xs">No manager-recorded outcomes yet.</p>
      )}
    </section>
  );
}
