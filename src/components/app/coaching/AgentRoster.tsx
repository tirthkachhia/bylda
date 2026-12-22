import { useState } from "react";
import "@/styles/bylda-v2.css";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { repsQuery, setAgentStatus } from "@/lib/queries";
import type { Rep } from "@/lib/coaching/types";
import { AddRepresentative } from "./AddRepresentative";

export function AgentStatusButton({
  org,
  rep,
  onRemoved,
}: {
  org: string;
  rep: Rep;
  onRemoved?: (id: string) => void;
}) {
  const qc = useQueryClient();
  // Pin the confirmed profile and revision even if the roster refreshes in the background.
  const [target, setTarget] = useState<Rep | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const restore = (target ?? rep).status === "archived";
  const action = restore ? "Restore agent" : "Remove agent";
  async function confirm() {
    if (!target || busy) return;
    setBusy(true);
    setError("");
    try {
      await setAgentStatus(org, target, restore ? "active" : "archived");
      setTarget(null);
      if (!restore) onRemoved?.(target.id);
      toast.success(
        restore ? `${target.name} restored` : `${target.name} removed from the active roster`,
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["reps", org] }),
        qc.invalidateQueries({ queryKey: ["rep", org, target.id] }),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t update this agent. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={restore ? "b2-button" : "b2-button agent-remove"}
        aria-label={`${action} · ${rep.name}`}
        disabled={busy}
        onClick={() => {
          setTarget(rep);
          setError("");
        }}
      >
        {action}
      </button>
      {target && (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setTarget(null);
          }}
        >
          <AlertDialogContent className="b2-modal agent-confirm">
            <AlertDialogTitle>
              {restore ? "Restore" : "Remove"} {target.name}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {restore
                ? "This profile will appear in the active roster, its previous teams and recording pickers again."
                : "This hides the profile from active rosters and new recording assignments. Past calls and reports stay saved. You can restore it under Removed agents."}
              {target.user_id && " Workspace membership is managed separately in Users."}
            </AlertDialogDescription>
            {error && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
              <button
                className={restore ? "b2-button b2-primary" : "b2-button agent-remove"}
                disabled={busy}
                type="button"
                onClick={() => void confirm()}
              >
                {busy ? "Saving…" : action}
              </button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}

export function AgentRoster({
  org,
  userId,
  onSaved,
  onRemoved,
}: {
  org: string;
  userId: string;
  onSaved?: (rep: Pick<Rep, "id" | "name">) => void;
  onRemoved?: (id: string) => void;
}) {
  const reps = useQuery(repsQuery(org, true));
  const [filter, setFilter] = useState("");
  const roster = (reps.data ?? []).filter((rep) => rep.status === "active");
  const removed = (reps.data ?? []).filter((rep) => rep.status === "archived");
  const matching =
    roster.length <= 6
      ? roster
      : roster.filter((rep) => rep.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <section className="b2-team-roster">
      <h2>Representatives</h2>
      <p>Manage recording profiles here. Sign-in access is managed separately.</p>
      <AddRepresentative
        organizationId={org}
        userId={userId}
        onSaved={(rep) => {
          setFilter("");
          onSaved?.(rep);
        }}
      />
      {reps.error ? (
        <p role="alert">
          Couldn’t load representatives.{" "}
          <button className="b2-link" onClick={() => void reps.refetch()}>
            Retry
          </button>
        </p>
      ) : reps.isPending ? (
        <p>Loading representatives…</p>
      ) : (
        <>
          <h3>
            {roster.length} active {roster.length === 1 ? "representative" : "representatives"}
          </h3>
          {roster.length > 6 && (
            <input
              type="search"
              aria-label="Find a representative"
              placeholder="Find a representative"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          )}
          {roster.length > 0 && !matching.length && <p>No matching representatives.</p>}
          <ul>
            {matching.map((rep) => (
              <li key={rep.id}>
                <Link
                  className="b2-link"
                  to="/app/v2"
                  viewTransition={false}
                  search={{ area: "people", view: "dossier", id: rep.id, repId: rep.id }}
                >
                  {rep.name}
                </Link>
                <span>{rep.user_id ? "Login linked" : "Recording profile"}</span>
                <AgentStatusButton org={org} rep={rep} onRemoved={onRemoved} />
              </li>
            ))}
          </ul>
          {!!removed.length && (
            <details>
              <summary>Removed agents ({removed.length})</summary>
              <ul>
                {removed.map((rep) => (
                  <li key={rep.id}>
                    <strong>{rep.name}</strong>
                    <AgentStatusButton org={org} rep={rep} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
