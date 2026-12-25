import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import {
  emptySalesContext,
  parseSalesContext,
  type SalesVersion,
} from "../../../../supabase/functions/_shared/coaching/sales-context";
import { SalesContextFields } from "./SalesContextFields";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";

const db: SupabaseClient = supabase;
type Row = SalesVersion & { created_at: string };
export function SalesContextSettings() {
  const { user, currentOrgId: org } = useAuth();
  const queryKey = ["sales-context", org, user?.id];
  const q = useQuery({
    queryKey,
    enabled: !!user && !!org,
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const member = await supabase
        .from("organization_members")
        .select("role")
        .eq("organization_id", org!)
        .eq("user_id", user!.id)
        .single();
      if (member.error) throw member.error;
      const role = String(member.data.role);
      if (role !== "manager" && role !== "owner") return null;
      const { data, error } = await db
        .from("sales_context_versions")
        .select("version,context,created_at")
        .eq("organization_id", org!)
        .order("version", { ascending: false })
        .limit(6);
      if (error) throw error;
      return { role, rows: data as Row[] };
    },
  });
  if (q.isPending) return <p role="status">Loading sales context…</p>;
  if (q.error)
    return (
      <p role="alert">
        Sales context could not load. <button onClick={() => void q.refetch()}>Retry</button>
      </p>
    );
  if (!q.data || !org)
    return <p>Ask your sales manager to review your team’s offer and coaching examples.</p>;
  return (
    <Editor
      key={org + user!.id + q.data.role}
      org={org}
      rows={q.data.rows}
      manager={q.data.role === "manager"}
    />
  );
}
function Editor({ org, rows, manager }: { org: string; rows: Row[]; manager: boolean }) {
  const client = useQueryClient();
  const latest = rows[0];
  const [draft, setDraft] = useState<SalesVersion | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const current = draft ?? latest ?? { version: 0, context: emptySalesContext };
  const readOnly = !!latest && !manager;
  const offerChanged = latest && latest.context.offer !== current.context.offer.trim();
  function edit(update: (previous: SalesVersion["context"]) => SalesVersion["context"]) {
    // File reads can settle together. Merge each result into the latest draft
    // while retaining the version that was current when editing began.
    setDraft((pending) => {
      const base = pending ?? current;
      const context = update(base.context);
      const newOffer =
        latest &&
        latest.context.offer === base.context.offer.trim() &&
        latest.context.offer !== context.offer.trim();
      const pause = newOffer && (context.playbook || context.wins);
      return { version: base.version, context: pause ? { ...context, enabled: false } : context };
    });
  }
  const conflict = current.version !== (latest?.version ?? 0);
  async function save() {
    if (busy || importing || readOnly || conflict) return;
    const context = parseSalesContext(current.context);
    if (!context) return setError("Enter an industry and offer.");
    setError("");
    setBusy(true);
    try {
      const { data, error } = await db.rpc("save_sales_context", {
        p_org: org,
        p_expected_version: current.version,
        p_context: context,
      });
      if (error) {
        if (error.code === "40001") {
          await client.invalidateQueries({ queryKey: ["sales-context", org] });
          setError("Another manager saved changes. Review the latest version before editing.");
          return;
        }
        throw error;
      }
      await client.invalidateQueries({ queryKey: ["sales-context", org] });
      setDraft(null);
      toast.success("Sales context saved · Version " + data);
    } catch {
      setError("Could not save. Check your manager access and try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="sales-editor">
      <h1>Offer & coaching</h1>
      <p className="sales-hint">
        {latest
          ? "Version " +
            latest.version +
            " · " +
            new Date(latest.created_at).toLocaleDateString() +
            " · "
          : ""}
        {readOnly
          ? "Only sales managers can change the offer and examples."
          : "Changes apply to new analyses and practice. Past grades stay the same."}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <SalesContextFields
          value={current.context}
          change={edit}
          importing={importing}
          onImport={setImporting}
          readOnly={readOnly || busy}
        />
        {offerChanged &&
          !current.context.enabled &&
          (current.context.playbook || current.context.wins) && (
            <p role="status" className="sales-hint">
              Examples are paused for this offer. Review Team examples above to turn them back on.
            </p>
          )}
        {error && <p role="alert">{error}</p>}
        {conflict && (
          <p role="alert">This draft is out of date. Discard it to load the latest offer.</p>
        )}
        {!readOnly && (
          <div className="sales-actions">
            <button
              className="figma-button figma-button-primary"
              type="submit"
              disabled={!draft || busy || importing || conflict}
            >
              {busy ? "Saving…" : latest ? "Save new version" : "Save sales context"}
            </button>
            {draft && (
              <button
                type="button"
                className="figma-button"
                disabled={busy || importing}
                onClick={() => {
                  setDraft(null);
                  setError("");
                }}
              >
                Discard draft
              </button>
            )}
          </div>
        )}
      </form>
      {rows.length > 1 && (
        <details className="sales-history">
          <summary>Previous offers</summary>
          <ol>
            {rows.slice(1).map((row) => (
              <li key={row.version}>
                <small>
                  Version {row.version} · {new Date(row.created_at).toLocaleDateString()}
                </small>
                <p>{row.context.offer}</p>
                {manager && (
                  <button
                    className="figma-button"
                    disabled={busy || importing}
                    onClick={() => edit((previous) => ({ ...previous, offer: row.context.offer }))}
                  >
                    Use this offer in draft
                  </button>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
