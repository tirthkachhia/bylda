import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { invokeEdge } from "@/lib/invokeEdge";
import { saveTeam, type Team } from "@/lib/coaching/workspace";

function suggestedName(email: string) {
  return email
    .split(/[@+]/)[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
    .slice(0, 120);
}

export function ManagerAgents({
  organizationId,
  teams,
  managerId,
  dialog = false,
}: {
  organizationId: string;
  teams: Team[];
  managerId: string;
  dialog?: boolean;
}) {
  const qc = useQueryClient();
  const sending = useRef(false);
  const [name, setName] = useState<string>();
  const [email, setEmail] = useState("");
  const [teamId, setTeamId] = useState("");
  const [teamName, setTeamName] = useState("Sales team");
  const [created, setCreated] = useState<Team>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const options = teams.length ? teams : created ? [created] : [];
  const selected =
    options.find((t) => t.id === teamId) ??
    (!teamId && options.length === 1 ? options[0] : undefined);
  const repName = name ?? suggestedName(email.trim());
  const ready = !!(
    managerId &&
    repName.trim() &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    (selected || (!options.length && !teamId && teamName.trim()))
  );

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current || !ready) return;
    sending.current = true;
    setBusy(true);
    setError("");
    setReceipt("");
    try {
      let team = selected;
      if (!team) {
        try {
          team = await saveTeam(organizationId, {
            name: teamName.trim(),
            manager_id: managerId,
            rep_ids: [],
            playbook_id: null,
          });
        } catch (e) {
          void qc.invalidateQueries({ queryKey: ["coaching-teams", organizationId] });
          throw new Error(
            (e as { code?: string })?.code === "23505"
              ? "That team name is taken. Choose another name or select an existing team."
              : "Could not create the team. Check your permissions and try again.",
          );
        }
        // Keep the new team on delivery failures so retry never creates a second team.
        const savedTeam = team;
        setCreated(savedTeam);
        setTeamId(savedTeam.id);
        qc.setQueryData<Team[]>(["coaching-teams", organizationId], (old) =>
          old?.some((t) => t.id === savedTeam.id) ? old : [...(old ?? []), savedTeam],
        );
      }
      const result = await invokeEdge<{ status: string; email_status?: string }>(
        "team-invite",
        {
          organizationId,
          teamId: team.id,
          name: repName.trim(),
          email: email.trim(),
          role: "member",
        },
        { retries: 0 },
      );
      const confirmation = ["added_existing", "already_member"].includes(result.status)
        ? repName.trim() + " is on " + team.name + "."
        : result.email_status === "added_existing"
          ? "Invitation ready for " +
            email.trim() +
            ". Ask the rep to sign in and accept under Account → Workspace invitations."
          : "Invite sent to " +
            email.trim() +
            ". The rep can open the email to join " +
            team.name +
            ".";
      setReceipt(confirmation);
      setName(undefined);
      setEmail("");
      toast.success(confirmation);
      for (const key of ["coaching-teams", "reps", "org-members", "behavior-manager-home"])
        void qc.invalidateQueries({ queryKey: [key, organizationId] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the invitation.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className={dialog ? "space-y-3" : "rounded-xl border p-4 space-y-3"}
      aria-label="Add an agent"
    >
      {!dialog && (
        <>
          <h2>Invite rep</h2>
          <p className="text-sm">Give a rep access to their own calls, coaching and reports.</p>
        </>
      )}
      <form className={dialog ? "grid gap-4" : "flex flex-wrap items-end gap-3"} onSubmit={invite}>
        <label className="grid gap-1 text-sm">
          Work email
          <input
            autoFocus={dialog}
            required
            type="email"
            autoComplete="off"
            className="rounded-md border p-2"
            placeholder="alex.smith@company.com"
            value={email}
            disabled={busy}
            onChange={(e) => {
              setEmail(e.target.value);
              setName(undefined);
              setError("");
              setReceipt("");
            }}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Rep name
          <input
            required
            maxLength={120}
            autoComplete="off"
            className="rounded-md border p-2"
            value={repName}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {!options.length ? (
          <label className="grid gap-1 text-sm">
            Create your first team on send
            <input
              required
              maxLength={150}
              className="rounded-md border p-2"
              value={teamName}
              disabled={busy}
              onChange={(e) => setTeamName(e.target.value)}
            />
          </label>
        ) : options.length === 1 && selected ? (
          <p className="text-sm self-center">Team · {selected.name}</p>
        ) : (
          <fieldset className="grid gap-2 text-sm">
            <legend>Choose a team</legend>
            {options.map((team) => (
              <label key={team.id} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="invite-team"
                  checked={selected?.id === team.id}
                  disabled={busy}
                  onChange={() => setTeamId(team.id)}
                />
                {team.name}
              </label>
            ))}
          </fieldset>
        )}
        <button
          className={dialog ? "b2-button b2-primary" : "figma-button figma-button-primary"}
          disabled={busy || !ready}
        >
          {busy ? "Sending…" : "Send invite"}
        </button>
      </form>
      {receipt && (
        <p role="status" className="text-sm break-words">
          {receipt}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
