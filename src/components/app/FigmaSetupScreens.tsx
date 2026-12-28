import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { coachingManagerPermissionQuery, integrationsQuery } from "@/lib/queries";
import { Page30SetupLayout } from "./Page30SetupLayout";
import { PlaybooksPanel } from "./coaching/PlaybooksPanel";
import { WorkspaceTeams } from "./coaching/WorkspaceTeams";
import { Users } from "@/routes/app.settings";
import { RecordingStatus } from "./coaching/RecordingStatus";

const priorities = [
  "Understand why deals are lost",
  "Improve discovery conversations",
  "Handle objections more effectively",
  "Improve closing and next steps",
  "Identify reps who need coaching",
  "Find patterns across the team",
];
const criteria = [
  "Discovery quality",
  "Problem impact",
  "Objection handling",
  "Conversation control",
  "Next-step execution",
];

export function FigmaSetupScreen({ step }: { step: string }) {
  const { currentOrgId, user, loading } = useAuth();
  const active = step === "insight" ? "analysis" : step;
  return (
    <Page30SetupLayout active={active} unlocked={Boolean(currentOrgId)}>
      {loading ? (
        <p role="status" className="setup-panel">
          Loading workspace…
        </p>
      ) : !user || !currentOrgId ? (
        <section className="setup-panel">
          <h1>Set up your workspace</h1>
          <Link className="figma-button page30-primary" to={user ? "/onboarding" : "/auth/sign-in"}>
            {user ? "Name your workspace" : "Sign in to continue"}
          </Link>
        </section>
      ) : step === "methodology" ? (
        <MethodologySetup />
      ) : step === "invite" ? (
        <TeamSetup />
      ) : step === "connect" ? (
        <ConnectSetup />
      ) : step === "analysis" || step === "insight" ? (
        <RecordingStatus organizationId={currentOrgId} first />
      ) : (
        <section className="setup-panel">
          <h1>Workspace setup</h1>
          <p>This setup step is unavailable.</p>
          <Link className="figma-button" viewTransition={false} to="/onboarding">
            Back to setup
          </Link>
        </section>
      )}
    </Page30SetupLayout>
  );
}

function MethodologySetup() {
  const { currentOrgId, user } = useAuth();
  const access = useQuery(coachingManagerPermissionQuery(currentOrgId ?? "", user?.id ?? ""));
  const [selected, setSelected] = useState<string[]>([]);
  const [method, setMethod] = useState("");
  const [editor, setEditor] = useState<"recommended" | "custom" | null>(null);
  const [draft, setDraft] = useState("");
  const [fileError, setFileError] = useState("");
  return (
    <div className="setup-columns">
      <section className="setup-panel">
        <h1>Set coaching priorities</h1>
        <p className="setup-hint">
          Start with suggested criteria or create a playbook from your team’s process.
        </p>
        {access.isLoading ? (
          <p role="status">Checking workspace access…</p>
        ) : access.data ? (
          <>
            <fieldset className="setup-options">
              <legend>Choose up to two coaching priorities</legend>
              {priorities.map((priority) => (
                <label key={priority}>
                  <input
                    type="checkbox"
                    checked={selected.includes(priority)}
                    disabled={selected.length >= 2 && !selected.includes(priority)}
                    onChange={(event) =>
                      setSelected((previous) =>
                        event.target.checked
                          ? [...previous, priority]
                          : previous.filter((item) => item !== priority),
                      )
                    }
                  />
                  {priority}
                </label>
              ))}
            </fieldset>
            <label className="figma-field">
              <span>Sales methodology (optional)</span>
              <select value={method} onChange={(event) => setMethod(event.target.value)}>
                <option value="">None</option>
                {["MEDDIC", "SPIN", "Challenger", "Sandler", "BANT", "Custom"].map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            {!editor && (
              <div className="setup-row">
                <button
                  className="figma-button"
                  type="button"
                  onClick={() => {
                    setDraft(
                      [
                        ...selected.map((item) => `Priority: ${item}.`),
                        ...(method ? [`Methodology: ${method}.`] : []),
                        ...criteria.map(
                          (criterion) =>
                            `Review ${criterion.toLowerCase()} when applicable to the call.`,
                        ),
                      ].join("\n"),
                    );
                    setEditor("recommended");
                  }}
                >
                  Review criteria
                </button>
                <button
                  className="figma-button"
                  type="button"
                  onClick={() => {
                    setDraft("");
                    setEditor("custom");
                  }}
                >
                  Write a playbook
                </button>
              </div>
            )}
            {!editor && (
              <details className="setup-details">
                <summary>Import a playbook</summary>
                <label className="figma-field">
                  <span>Text or Markdown · up to 12,000 characters</span>
                  <input
                    type="file"
                    accept=".txt,.md,text/plain,text/markdown"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      if (!file) return;
                      setFileError("");
                      try {
                        if (file.size > 48000 || !/\.(txt|md)$/i.test(file.name))
                          throw new Error(
                            "Choose a TXT or Markdown playbook up to 12,000 characters.",
                          );
                        const content = (await file.text()).trim();
                        if (!content || content.length > 12000)
                          throw new Error("Choose a nonempty playbook up to 12,000 characters.");
                        setDraft(content);
                        setEditor("custom");
                      } catch (error) {
                        setFileError(
                          error instanceof Error ? error.message : "Could not read the playbook.",
                        );
                      }
                    }}
                  />
                </label>
              </details>
            )}
            {fileError && <p role="alert">{fileError}</p>}
            {editor && (
              <PlaybooksPanel
                draft={{
                  name: editor === "recommended" ? "Coaching criteria" : "",
                  content: draft,
                }}
              />
            )}
          </>
        ) : (
          <p role={access.error ? "alert" : undefined}>
            {access.error
              ? "Workspace access could not be verified."
              : "Workspace managers can edit coaching criteria."}
          </p>
        )}
        <div className="setup-row setup-next">
          <Link className="figma-button" viewTransition={false} to="/onboarding">
            Back
          </Link>
          <Link
            className="figma-button page30-primary"
            viewTransition={false}
            to="/setup/$step"
            params={{ step: "invite" }}
          >
            Continue to team
          </Link>
        </div>
      </section>
      <aside className="setup-panel">
        <h2>Recommended criteria</h2>
        <ul className="setup-list">
          {criteria.map((criterion) => (
            <li key={criterion}>{criterion}</li>
          ))}
        </ul>
        <p className="setup-hint mt-3">Criteria apply where the call provides relevant evidence.</p>
      </aside>
    </div>
  );
}

function TeamSetup() {
  const [structure, setStructure] = useState<"team" | "agency">("team");
  return (
    <section className="setup-panel">
      <h1>Build your team</h1>
      <div className="setup-options" aria-label="Team structure">
        <button
          className="figma-button"
          aria-pressed={structure === "team"}
          onClick={() => setStructure("team")}
        >
          Sales team
        </button>
        <button
          className="figma-button"
          aria-pressed={structure === "agency"}
          onClick={() => setStructure("agency")}
        >
          Agency teams
        </button>
      </div>
      <p className="setup-hint">
        {structure === "team"
          ? "Create a team and assign its manager and reps."
          : "Create one team per group and assign its manager. Workspace membership governs access."}
      </p>
      <WorkspaceTeams />
      <details className="setup-details">
        <summary>People and invitations</summary>
        <Users rolesOnly={false} bulk />
      </details>
      <div className="setup-row setup-next">
        <Link
          className="figma-button"
          viewTransition={false}
          to="/setup/$step"
          params={{ step: "methodology" }}
        >
          Back
        </Link>
        <Link
          className="figma-button page30-primary"
          viewTransition={false}
          to="/setup/$step"
          params={{ step: "connect" }}
        >
          Continue to calls
        </Link>
      </div>
    </section>
  );
}

function ConnectSetup() {
  const { user } = useAuth();
  const sources = useQuery({ ...integrationsQuery(user?.id ?? ""), enabled: !!user });
  return (
    <section className="setup-panel">
      <h1>Add your calls</h1>
      <p className="setup-hint">
        Upload a recording or a speaker-labeled transcript, or connect a call source.
      </p>
      {sources.isLoading && <p role="status">Checking call sources…</p>}
      {sources.error && (
        <p role="alert">
          Sources could not load.{" "}
          <button className="underline" onClick={() => void sources.refetch()}>
            Retry
          </button>
        </p>
      )}
      <div className="setup-row">
        <Link
          className="figma-button page30-primary"
          to="/app/v2"
          search={{ area: "calls", view: "import", id: undefined }}
        >
          Import calls
        </Link>
        <Link className="figma-button" to="/app/integrations" search={{ tab: "sources" }}>
          Connect a source
        </Link>
      </div>
      <details className="setup-details">
        <summary>Call sources and connection status</summary>
        <p className="setup-hint">
          Managers can add outcomes later from Calls using a CSV with saved call IDs.
        </p>
        <ul className="setup-list">
          {[
            ["close_io", "Close"],
            ["readymode", "ReadyMode"],
            ["hubspot", "HubSpot"],
            ["salesforce", "Salesforce"],
            ["zoom", "Zoom"],
            ["gong", "Gong"],
            ["aircall", "Aircall"],
            ["googlemeet", "Google Meet"],
          ].map(([key, label]) => (
            <li key={key}>
              <strong>{label}</strong>
              <Link className="figma-button" to="/app/integrations" search={{ tab: "sources" }}>
                {sources.data?.some((item) => item.integration_key === key && item.is_connected)
                  ? "Manage connection"
                  : "Setup options"}
              </Link>
            </li>
          ))}
        </ul>
      </details>
      <div className="setup-row setup-next">
        <Link
          className="figma-button"
          viewTransition={false}
          to="/setup/$step"
          params={{ step: "invite" }}
        >
          Back
        </Link>
        <Link
          className="figma-button page30-primary"
          viewTransition={false}
          to="/setup/$step"
          params={{ step: "analysis" }}
        >
          Check first analysis
        </Link>
      </div>
    </section>
  );
}
