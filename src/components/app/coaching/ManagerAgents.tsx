import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { invokeEdge } from "@/lib/invokeEdge";
import type { Team } from "@/lib/coaching/workspace";

export function ManagerAgents({
  organizationId,
  teams,
}: {
  organizationId: string;
  teams: Team[];
}) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [teamId, setTeamId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const selectedTeam =
    teams.find((t) => t.id === teamId)?.id ?? (!teamId && teams.length === 1 ? teams[0].id : "");
  async function invite(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !selectedTeam) return;
    setBusy(true);
    setError("");
    setReceipt("");
    try {
      const result = await invokeEdge<{ status: string; email_status?: string }>(
        "team-invite",
        {
          organizationId,
          teamId: selectedTeam,
          name: name.trim(),
          email: email.trim(),
          role: "member",
        },
        { retries: 0 },
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["coaching-teams", organizationId] }),
        qc.invalidateQueries({ queryKey: ["reps", organizationId] }),
        qc.invalidateQueries({ queryKey: ["org-members", organizationId] }),
        qc.invalidateQueries({ queryKey: ["behavior-manager-home", organizationId] }),
      ]);
      setName("");
      setEmail("");
      const confirmation = ["added_existing", "already_member"].includes(result.status)
        ? "Agent added to your team."
        : result.email_status === "added_existing"
          ? "Invitation ready in Bylda. Ask the agent to sign in and accept it under Workspace invitations."
          : "Invitation pending. Access starts when the agent accepts.";
      setReceipt(confirmation);
      toast.success(confirmation);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Agent could not be added.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-xl border p-4 space-y-3" aria-label="Add an agent">
      <h2>Add an agent</h2>
      <p className="text-xs text-by-text-secondary">
        Invite an agent to sign in and link their calls, coaching and reports to your team. Existing
        accounts keep their password.
      </p>
      {!teams.length ? (
        <p className="text-xs">Create your team first, then add its agents here.</p>
      ) : (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void invite(event)}>
          <label className="figma-field">
            Agent name
            <input
              required
              maxLength={120}
              autoComplete="name"
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="figma-field">
            Work email
            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              disabled={busy}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="figma-field">
            Team
            <select
              value={selectedTeam}
              disabled={busy}
              onChange={(e) => setTeamId(e.target.value)}
            >
              {!selectedTeam && <option value="">Choose a team</option>}
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="figma-button figma-button-primary mb-[18px]"
            disabled={busy || !selectedTeam || !name.trim() || !email.trim()}
          >
            {busy ? "Adding agent…" : "Add agent"}
          </button>
        </form>
      )}
      {receipt && <p role="status">{receipt}</p>}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
