import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { pendingInvitationsQuery, acceptCoachingInvitation } from "@/lib/coaching/invitations";
import { useAuth } from "@/lib/auth";
import { useWorkspace } from "../context";
import { Action, Notice } from "../primitives";
import { QueryState } from "./QueryState";
export function LiveInvitations() {
  const { service } = useWorkspace(),
    c = service.context!,
    { switchWorkspace } = useAuth(),
    q = useQuery(pendingInvitationsQuery(c.userId));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function accept(id: string) {
    setBusy(true);
    setError("");
    try {
      const org = await acceptCoachingInvitation(id);
      await switchWorkspace(org);
      window.location.replace("/app/v2");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invitation could not be accepted.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h2>Workspace invitations</h2>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {!q.data?.length ? (
          <p>No pending invitations.</p>
        ) : (
          q.data.map((i) => (
            <article key={i.id}>
              {i.workspaceName && <h3 className="break-words">{i.workspaceName}</h3>}
              <p>
                Invitation for role {i.role} · expires {i.expires_at}
              </p>
              {Date.parse(i.expires_at) <= Date.now() ? (
                <Notice>This invitation expired. Ask the inviter to reissue it.</Notice>
              ) : !i.workspaceName ? (
                <Notice>
                  Workspace unavailable. Verify your invited email or ask for a new invitation.
                </Notice>
              ) : (
                <Action disabled={busy} onClick={() => void accept(i.id)}>
                  Accept and open inviting workspace
                </Action>
              )}
            </article>
          ))
        )}
      </QueryState>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
