import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { invokeEdge } from "@/lib/invokeEdge";
import { downloadFile } from "@/lib/download";
export function PrivacySettings() {
  const { currentOrgId } = useAuth();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function exportData() {
    setBusy(true);
    setMessage("");
    try {
      const r = await invokeEdge<{ data: unknown }>(
        "coaching-data-controls",
        { organization_id: currentOrgId, action: "export" },
        { timeoutMs: 110000, retries: 0 },
      );
      downloadFile(
        "bylda-workspace-call-data.json",
        JSON.stringify(r.data, null, 2),
        "application/json",
      );
      setMessage("Workspace call-data export downloaded.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4">
      <h1>Data & privacy</h1>
      <p className="text-sm leading-6">
        Audio is private. Workspace members can review shared calls. Private rooms require
        membership.
      </p>
      <details>
        <summary>Analysis history</summary>Reanalysis reuses the transcript and keeps earlier
        reviews. Human notes stay separate.
      </details>
      <button className="figma-button" disabled={busy} onClick={() => void exportData()}>
        {busy ? "Preparing export…" : "Export workspace call data"}
      </button>
      <p className="text-xs">
        Owners and admins can export calls, transcripts, analyses, notes, assignments, guidance and
        reports as JSON. Credentials, private messages and billing records are excluded.
      </p>
      <Link className="figma-button" to="/app/crm/calls">
        Review or delete individual calls
      </Link>
      <p className="text-xs">
        Deleting a call removes the source and its analyses. Report quotes and copied messages may
        remain. Display preferences don’t schedule deletion or redact workspace data.
      </p>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
export function DeleteWorkspace() {
  const { currentOrgId, currentOrg, user } = useAuth();
  const [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const allowed = currentOrg?.owner_id === user?.id;
  return (
    <section className="space-y-3">
      <p className="text-xs">
        Permanently removes the workspace and its dependent database records. Recording cleanup runs
        through the deployed background worker. External-provider copies are outside this workspace.
      </p>
      {allowed && (
        <label className="figma-field">
          Type DELETE {currentOrg?.name}
          <input value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      <button
        className="figma-button text-red-700"
        disabled={!allowed || busy || text !== `DELETE ${currentOrg?.name}`}
        onClick={() => {
          if (!window.confirm("Permanently delete this workspace and its call history?")) return;
          setBusy(true);
          void invokeEdge(
            "coaching-data-controls",
            { organization_id: currentOrgId, action: "delete_workspace", confirmation: text },
            { timeoutMs: 110000, retries: 0 },
          )
            .then(() => window.location.assign("/onboarding"))
            .catch((e) => setError(e.message))
            .finally(() => setBusy(false));
        }}
      >
        Delete workspace
      </button>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
