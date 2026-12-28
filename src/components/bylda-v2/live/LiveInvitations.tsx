import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { pendingInvitationsQuery, acceptCoachingInvitation } from "@/lib/coaching/invitations";
import { useAuth } from "@/lib/auth";
import { Action, Notice } from "../primitives";
import { QueryState } from "./QueryState";

/** Invitations belong to the signed-in account, even before it has workspace access. */
export function LiveInvitations({ compact = false }: { compact?: boolean } = {}) {
  const { user } = useAuth();
  return user ? <AccountInvitations key={user.id} userId={user.id} compact={compact} /> : null;
}

function AccountInvitations({ userId, compact }: { userId: string; compact: boolean }) {
  const { switchWorkspace } = useAuth(),
    q = useQuery(pendingInvitationsQuery(userId));
  const [busy, setBusy] = useState(false),
    [accepted, setAccepted] = useState<string | null>(null),
    [error, setError] = useState("");

  async function open(invitation?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const org = accepted ?? (invitation && (await acceptCoachingInvitation(invitation)));
      if (!org) throw new Error("Invitation could not be verified.");
      // Switching may fail after acceptance. Retry membership verification alone.
      setAccepted(org);
      await switchWorkspace(org);
      window.location.replace("/app/v2");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open this workspace.");
    } finally {
      setBusy(false);
    }
  }
  if (compact && !accepted && !q.isPending && !q.error && !q.data?.length) return null;
  return (
    <section className="grid gap-3" aria-label="Workspace invitations">
      <h2>{compact ? "Join an existing team" : "Workspace invitations"}</h2>
      {accepted ? (
        <>
          <p role="status">Invitation accepted.</p>
          <Action disabled={busy} onClick={() => void open()}>
            Open workspace
          </Action>
        </>
      ) : (
        <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
          {!q.data?.length ? (
            <p>No pending invitations.</p>
          ) : (
            q.data.map((i) => (
              <article key={i.id} className="grid gap-2">
                {i.workspaceName && <h3 className="break-words">{i.workspaceName}</h3>}
                {!Number.isFinite(Date.parse(i.expires_at)) ||
                Date.parse(i.expires_at) <= Date.now() ? (
                  <Notice>This invitation expired. Ask the inviter to reissue it.</Notice>
                ) : !i.workspaceName ? (
                  <Notice>
                    Workspace unavailable. Verify your invited email or ask for a new invitation.
                  </Notice>
                ) : (
                  <>
                    <p>
                      {i.role} · Expires {new Date(i.expires_at).toLocaleString()}
                    </p>
                    <Action primary disabled={busy} onClick={() => void open(i.id)}>
                      Accept and open inviting workspace
                    </Action>
                  </>
                )}
              </article>
            ))
          )}
        </QueryState>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
