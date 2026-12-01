import { useState } from "react";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Modal, Notice, Section, Tabs } from "./primitives";
export function Administration() {
  const { role, data, service, notify } = useWorkspace(),
    [tab, setTab] = useState("Organization"),
    [name, setName] = useState("Northline"),
    [confirmation, setConfirmation] = useState(false),
    [deleteText, setDeleteText] = useState("");
  if (role !== "manager")
    return (
      <Empty
        title="Organization administration is restricted"
        action={<Go area="home">Back to my home</Go>}
      >
        Your account and security remain available through the existing account settings.
      </Empty>
    );
  if (service.mode === "live")
    return (
      <Empty
        title="Administration adapters are not connected"
        action={
          <a className="b2-link" href="/app/settings">
            Open existing settings ›
          </a>
        }
      >
        No demonstration organization, plan or source state is substituted for your workspace.
      </Empty>
    );
  const tabs = [
    "Organization",
    "Workspaces",
    "Team",
    "Roles",
    "Integrations",
    "Notifications",
    "Account",
    "Security",
    "Data controls",
    "Billing",
    "Audit log",
  ];
  return (
    <>
      <Tabs items={tabs} value={tab} onChange={setTab} label="Administration" />
      <div className="b2-admin-content">
        <h1>{tab}</h1>
        {tab === "Organization" || tab === "Workspaces" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              notify("Settings draft reviewed. No organization settings were saved.");
            }}
          >
            <Field label={tab === "Organization" ? "Organization name" : "Workspace name"}>
              <input required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Sales context">
              <select>
                <option>Insurance · phone sales</option>
              </select>
            </Field>
            <Field label="Time zone">
              <select>
                <option>America/New_York</option>
                <option>Etc/UTC</option>
              </select>
            </Field>
            <Field label="Default comparison period">
              <select>
                <option>Previous period of equal length</option>
              </select>
            </Field>
            <Action type="submit" primary>
              Review settings draft
            </Action>
          </form>
        ) : tab === "Team" || tab === "Roles" ? (
          <>
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Visibility</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.people.map((p) => (
                  <tr key={p.id}>
                    <th>{p.name}</th>
                    <td>Representative</td>
                    <td>Own + explicitly shared evidence</td>
                    <td>
                      <Action
                        onClick={() =>
                          notify("Role changes require server authorization. No role was changed.")
                        }
                      >
                        Review access
                      </Action>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Notice>
              Role presentation does not grant access. Existing server policy remains authoritative.
            </Notice>
          </>
        ) : tab === "Integrations" ? (
          <>
            {["Dialer / phone system", "Video meetings", "CRM outcomes"].map((s) => (
              <Section title={s} key={s}>
                <p>Connection health is unverified.</p>
                <Action
                  onClick={() =>
                    notify(
                      "Use the existing integration page. No source was connected or synchronized.",
                    )
                  }
                >
                  Review connection
                </Action>
              </Section>
            ))}
            <a className="b2-link" href="/app/integrations">
              Existing integrations ›
            </a>
          </>
        ) : tab === "Security" ? (
          <>
            <Section title="Two-step verification">
              <p>
                Authentication services and authenticator enrollment remain in the existing
                application.
              </p>
              <a href="/app/settings?tab=security" className="b2-link">
                Open secure account settings ›
              </a>
            </Section>
            <Notice>No authenticator or session has been modified.</Notice>
          </>
        ) : tab === "Data controls" ? (
          <>
            <Field label="Recording retention">
              <select disabled>
                <option>Read organization policy before editing</option>
              </select>
            </Field>
            <Action onClick={() => setConfirmation(true)}>Review deletion request</Action>
            <Notice>
              Deletion and retention are not connected in this frontend. No records are changed.
            </Notice>
          </>
        ) : tab === "Billing" ? (
          <>
            <Section title="Subscription">
              <p>Plan and payment details must be read from the existing billing client.</p>
              <a href="/app/billing" className="b2-link">
                Existing billing page ›
              </a>
            </Section>
            <Action disabled>Change plan · integration required</Action>
          </>
        ) : tab === "Audit log" ? (
          <Empty title="Audit records have not been loaded">
            No activity has been invented. Connect the existing audit log query with the appropriate
            access scope.
          </Empty>
        ) : tab === "Notifications" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              notify("Notification preference draft reviewed. No preferences were saved.");
            }}
          >
            {[
              "Post-call feedback",
              "Weekly intelligence",
              "Development review",
              "Source health",
            ].map((t) => (
              <label className="b2-checkbox" key={t}>
                <input type="checkbox" defaultChecked />
                {t}
              </label>
            ))}
            <Action type="submit">Review preference draft</Action>
          </form>
        ) : (
          <>
            <Field label="Display name">
              <input defaultValue="Taylor Brooks" />
            </Field>
            <a href="/app/settings" className="b2-link">
              Existing account settings ›
            </a>
          </>
        )}
        <Notice>
          {service.mode === "demo"
            ? "Demonstration administration. Changes are not sent to any service."
            : "This new administration presentation is awaiting verified adapters. Existing settings remain available."}
        </Notice>
      </div>
      <Modal
        title="Review data deletion"
        description="Deletion is irreversible and must be authorized by the backend."
        open={confirmation}
        onClose={() => setConfirmation(false)}
      >
        <Field label="Type DELETE to review the request">
          <input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
        </Field>
        <div className="b2-actions">
          <Action onClick={() => setConfirmation(false)}>Cancel</Action>
          <Action
            disabled={deleteText !== "DELETE"}
            onClick={() =>
              notify("No deletion was submitted. This presentation has no deletion adapter.")
            }
          >
            Review deletion draft
          </Action>
        </div>
      </Modal>
    </>
  );
}
const stateCopy: Record<
  string,
  { title: string; body: string; tone?: "neutral" | "warning" | "error" }
> = {
  empty: {
    title: "No conversations yet",
    body: "Connect a source or import a conversation to begin.",
  },
  loading: {
    title: "Loading intelligence…",
    body: "Measurements are shown only after their evidence is available.",
  },
  processing: {
    title: "Conversations are processing",
    body: "Wait for the actual processing stage to complete; no estimated measurement is shown.",
  },
  partial: {
    title: "Some data is unavailable",
    body: "Showing 128 of 142 conversations. The CRM connection has not delivered outcomes since Nov 22.",
    tone: "warning",
  },
  "no-results": {
    title: "No matching conversations",
    body: "Try a broader search or clear the current filters.",
  },
  error: {
    title: "Intelligence could not load",
    body: "Your selection is preserved. Retry the connection.",
    tone: "error",
  },
  connection: {
    title: "Connection unavailable",
    body: "Reconnect before opening a source recording or saving an action.",
    tone: "error",
  },
  source: {
    title: "Source unavailable",
    body: "The source recording is not linked. Summarized evidence remains distinguishable from transcript.",
  },
  transcript: {
    title: "Incomplete transcript",
    body: "Missing passages are excluded from eligibility. Verify the source before coaching.",
    tone: "warning",
  },
  conflicting: {
    title: "Conflicting evidence",
    body: "The observations do not support one interpretation. Review both sources.",
    tone: "warning",
  },
  periods: {
    title: "These periods cannot be compared",
    body: "Periods overlap or use different eligibility definitions. No change is inferred.",
    tone: "warning",
  },
  permission: {
    title: "This evidence is restricted",
    body: "Only your own conversations and explicitly shared examples are available.",
  },
  success: {
    title: "Demonstration action completed",
    body: "This is a local frontend state; no backend operation was performed.",
  },
  "reduced-motion": {
    title: "Reduced motion",
    body: "Transitions respect your system preference. Information remains available without animation.",
  },
  limited: {
    title: "Limited intelligence",
    body: "One conversation supports observations. It cannot establish a recurring pattern.",
  },
  developing: {
    title: "Evidence is developing",
    body: "Keep observation counts and eligible denominators visible. Maturity thresholds require validation.",
  },
  "first-use": {
    title: "Your intelligence starts here",
    body: "Add a conversation to see an evidence-backed finding.",
  },
  skeleton: {
    title: "Loading available evidence…",
    body: "Placeholder geometry represents loading, never a real measurement.",
  },
  stale: {
    title: "This data may be stale",
    body: "Reconnect to verify the reporting period and latest source state.",
    tone: "warning",
  },
  outcome: {
    title: "Outcome not available",
    body: "Behavioral observations remain readable; outcome relationships are unavailable.",
  },
  disabled: {
    title: "This action is unavailable",
    body: "A permission or integration dependency is required. No write was attempted.",
  },
  confirmation: {
    title: "Review before executing",
    body: "Confirm the action, participants, scope and object version before sending.",
  },
  undo: {
    title: "Demonstration change undone",
    body: "Only a local presentation change was reverted. No remote record changed.",
  },
  retry: {
    title: "Ready to recover",
    body: "Reload the authoritative state before retrying an uncertain write.",
  },
  disputed: {
    title: "Interpretation under review",
    body: "The original evidence is preserved while a disputed finding is reviewed.",
  },
  health: {
    title: "Source health is unverified",
    body: "Connection and ingestion health must come from the source service.",
  },
};
export function SystemStates() {
  const { location, go } = useWorkspace(),
    [state, setState] = useState(location.view ?? "partial");
  const value = stateCopy[state] ?? stateCopy.partial;
  return (
    <>
      <h1>System and recovery states</h1>
      <div className="b2-toolbar">
        <Field label="Review state">
          <select value={state} onChange={(e) => setState(e.target.value)}>
            {Object.entries(stateCopy).map(([key, v]) => (
              <option key={key} value={key}>
                {v.title}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Notice tone={value.tone}>{value.title}</Notice>
      {state === "loading" || state === "skeleton" ? (
        <div aria-busy="true" className="b2-skeleton">
          <span />
          <span />
          <span />
        </div>
      ) : (
        <Empty
          title={value.title}
          action={
            <Action onClick={() => go(state === "no-results" ? "calls" : "home")}>
              {state === "no-results" ? "Clear filters" : "Return to home"}
            </Action>
          }
        >
          {value.body}
        </Empty>
      )}
      <Notice>
        Review specimen. Production state selection must come from the adapter; this selector does
        not change service state.
      </Notice>
    </>
  );
}
