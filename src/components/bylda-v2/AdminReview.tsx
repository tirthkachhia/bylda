import { useState, type ReactNode } from "react";
import { proposedPermissions, auditSpecimen } from "@/lib/bylda-v2/admin-fixtures";
import { useWorkspace } from "./context";
import { Action, Empty, Field, Go, Modal, Notice, Section, Tabs } from "./primitives";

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
const views: Record<string, string> = {
  Organization: "organization",
  Workspaces: "workspaces",
  Team: "team",
  Roles: "roles",
  Integrations: "integrations",
  Notifications: "notifications",
  Account: "account",
  Security: "security",
  "Data controls": "data-controls",
  Billing: "billing",
  "Audit log": "audit-log",
};
export function SpecimenTable({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return (
    <div className="b2-table-scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (j === 0 ? <th key={j}>{cell}</th> : <td key={j}>{cell}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function AdminReview() {
  const { data, setData, location, role, service, notify } = useWorkspace();
  const [view, setView] = useState(location.view ?? "organization");
  const admin = data.administration;
  const initialTab =
    view.includes("integration") || view === "connect-source"
      ? "Integrations"
      : view.includes("member") || view.startsWith("role-change")
        ? "Roles"
        : view === "delete-confirmation"
          ? "Data controls"
          : ["plans", "subscription"].includes(view)
            ? "Billing"
            : (tabs.find((t) => views[t] === view) ?? "Organization");
  const [tab, setTab] = useState(initialTab),
    [confirmRole, setConfirmRole] = useState(view.startsWith("role-change")),
    [memberRole, setMemberRole] = useState(
      view.startsWith("role-change")
        ? "Manager"
        : (admin?.members.find((m) => m.id === (location.id ?? "jordan"))?.role ??
            "Representative"),
    ),
    [invite, setInvite] = useState(false),
    [deleting, setDeleting] = useState(view === "delete-confirmation"),
    [deleteText, setDeleteText] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [auditFilter, setAuditFilter] = useState("All events");
  if (role !== "manager")
    return (
      <Empty
        title="Organization administration is restricted"
        action={
          <a className="b2-link" href="/app/settings">
            My account and security
          </a>
        }
      >
        Organization permissions remain server-authorized.
      </Empty>
    );
  if (service.mode !== "demo" || !admin)
    return (
      <Empty
        title="Administration adapters are not connected"
        action={
          <a className="b2-link" href="/app/settings">
            Open existing settings
          </a>
        }
      >
        No demonstration organization, plan or source state is substituted for your workspace.
      </Empty>
    );
  const member = admin.members.find((m) => m.id === (location.id ?? "jordan")) ?? admin.members[1];
  const draft = (what: string) => {
    setReviewed(true);
    notify(`${what} reviewed locally. No backend state changed or message was sent.`);
  };
  const action = (label: string, fn?: () => void) => (
    <Action onClick={fn ?? (() => draft(label))}>{label}</Action>
  );
  const switchTab = (next: string) => {
    setTab(next);
    setView(views[next]);
    setConfirmRole(false);
    setReviewed(false);
  };
  const sourceLink = (label: string, target = "integration-detail", id = "crm") => (
    <Go area="admin" view={target} id={id}>
      {label}
    </Go>
  );
  const selectedSource =
    admin.sources.find((s) => s.id === (location.id ?? "crm")) ?? admin.sources[2];
  return (
    <>
      <p className="b2-meta">Illustrative organization · changes remain local drafts</p>
      <div className="b2-admin-layout">
        <aside>
          <Tabs
            items={tabs}
            value={tab}
            onChange={switchTab}
            label="Administration"
            orientation="vertical"
          />
        </aside>
        <div className="b2-admin-content">
          {tab === "Team" ? (
            <>
              <h1>Team</h1>
              <Action primary onClick={() => setInvite(true)}>
                Invite people
              </Action>
              <SpecimenTable
                headers={["Person", "Role", "Status", "Last active", "Action"]}
                rows={admin.members.map((m) => [
                  m.name,
                  m.role,
                  m.status,
                  m.lastActive,
                  m.id === "taylor" ? (
                    "—"
                  ) : m.status === "Invitation expired" ? (
                    action("Reissue", () => draft("Invitation reissue draft"))
                  ) : (
                    <Go area="admin" view="member-access" id={m.id}>
                      Manage
                    </Go>
                  ),
                ])}
              />
              <Go area="admin" view="member-access" id="jordan">
                Review member access
              </Go>
            </>
          ) : tab === "Roles" ? (
            <>
              {confirmRole ? (
                <>
                  <h1>
                    Make {member.name.split(" ")[0]} a {memberRole.toLowerCase()}?
                  </h1>
                  <SpecimenTable
                    headers={["Access gained", "Applies to"]}
                    rows={
                      memberRole === "Manager"
                        ? [
                            ["See team conversations", "All representatives on the team"],
                            ["See peer measurements", "All representatives on the team"],
                            ["Configure monitoring", "Team"],
                          ]
                        : memberRole === "Admin"
                          ? [
                              ["Manage integrations and billing", "Organization"],
                              ["Delete conversation data", "Authorized requests"],
                              ["Team evidence", "Subject to organization policy"],
                            ]
                          : [
                              ["Own conversations and shared examples", "This representative"],
                              ["Team conversations and peer measurements", "Not included"],
                            ]
                    }
                  />
                  <p>
                    Representatives can see that a role changed. Production changes require an
                    authorized audit event.
                  </p>
                  <div className="b2-actions">
                    <Action
                      primary
                      onClick={() => {
                        setData({
                          ...data,
                          administration: {
                            ...admin,
                            members: admin.members.map((m) =>
                              m.id === member.id ? { ...m, role: memberRole as typeof m.role } : m,
                            ),
                          },
                        });
                        setConfirmRole(false);
                        draft("Demonstration member role");
                      }}
                    >
                      Review demonstration role change
                    </Action>
                    <Action onClick={() => setConfirmRole(false)}>Keep current role</Action>
                  </div>
                </>
              ) : view === "member-access" || view.startsWith("role-change") ? (
                <>
                  <h1>{member.name} · access</h1>
                  <p>Role decides what this person can see</p>
                  <Field label="Proposed member role">
                    <select
                      value={memberRole}
                      onChange={(e) => setMemberRole(e.target.value as typeof memberRole)}
                    >
                      {["Representative", "Manager", "Admin"].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </Field>
                  <p className="b2-meta">Current illustrative role: {member.role}</p>
                  <SpecimenTable
                    headers={["Can see", `As ${memberRole.toLowerCase()}`]}
                    rows={[
                      ["Own conversations", "Yes"],
                      [
                        "Team conversations",
                        memberRole === "Manager" ? "Yes" : memberRole === "Admin" ? "Policy" : "No",
                      ],
                      ["Shared examples", "Yes"],
                      [
                        "Peer measurements",
                        memberRole === "Manager" ? "Yes" : memberRole === "Admin" ? "Policy" : "No",
                      ],
                    ]}
                  />
                  <Notice tone="warning">
                    Proposed matrix. Validate against policy and backend. This selector never grants
                    application access.
                  </Notice>
                  <Action
                    primary
                    disabled={memberRole === member.role}
                    onClick={() => setConfirmRole(true)}
                  >
                    Review access change
                  </Action>
                  <Go area="admin" view="roles">
                    Full permission matrix
                  </Go>
                </>
              ) : (
                <>
                  <h1>Roles and permissions</h1>
                  <SpecimenTable
                    headers={["Permission", "Manager", "Representative", "Admin"]}
                    rows={proposedPermissions}
                  />
                  <Notice tone="warning">
                    Proposed matrix. Validate against policy and backend before implementation.
                  </Notice>
                  {action("Review permission draft")}
                </>
              )}
            </>
          ) : tab === "Integrations" ? (
            <>
              {view === "connect-source" ? (
                <>
                  <h1>Connect {selectedSource.name}</h1>
                  <p className="b2-meta">Step 2 of 3 · Review access</p>
                  <SpecimenTable
                    headers={["Bylda will", "Detail"]}
                    rows={[
                      ["Read", "Outcome stage, close date, owner"],
                      ["Not write", "No records are created or changed"],
                      ["Sync", "Daily. First import covers the last 90 days"],
                      ["Remove", "Disconnect at any time; imported outcomes can be deleted"],
                    ]}
                  />
                  <Notice>
                    Provider and field names are placeholders. Authorization is not connected; no
                    provider session starts here.
                  </Notice>
                  {action("Review provider connection draft")}
                  <Go area="admin" view="integrations">
                    Cancel
                  </Go>
                </>
              ) : view === "integration-detail" ? (
                <>
                  <h1>{selectedSource.name}</h1>
                  <p className="b2-meta">
                    {selectedSource.status} · last successful sync {selectedSource.sync}
                  </p>
                  {selectedSource.id === "crm" ? (
                    <>
                      <SpecimenTable
                        headers={["Data", "Direction", "Used for"]}
                        rows={[
                          ["Outcome stage", "Read", "Outcome associations"],
                          ["Close date", "Read", "Comparable periods"],
                          ["Owner", "Read", "Matching calls to representatives"],
                        ]}
                      />
                      <p>Not read: email content, contact notes, payment details.</p>
                      <Notice tone="warning">
                        While disconnected, outcomes after Nov 22 show as missing, not as losses.
                      </Notice>
                    </>
                  ) : (
                    <Notice>
                      This provider's detailed permissions are not supplied. Review the existing
                      integration before authorizing it.
                    </Notice>
                  )}
                  <div className="b2-actions">
                    {sourceLink("Reconnect", "connect-source", selectedSource.id)}
                    {action("Review disconnect draft")}
                    {sourceLink("All integrations", "integrations")}
                  </div>
                </>
              ) : (
                <>
                  <h1>Integrations</h1>
                  <SpecimenTable
                    headers={["Source", "Status", "Last sync", "Action"]}
                    rows={admin.sources.map((s) => {
                      const disconnected = view === "integration-disconnected" && s.id === "dialer";
                      return [
                        s.name,
                        disconnected ? "Disconnected" : s.status,
                        disconnected ? "Nov 29, 11:15" : s.sync,
                        sourceLink(
                          disconnected || s.status === "Reconnect needed"
                            ? "Reconnect"
                            : s.status === "Not connected"
                              ? "Connect"
                              : "Manage",
                          s.status === "Not connected" || disconnected
                            ? "connect-source"
                            : "integration-detail",
                          s.id,
                        ),
                      ];
                    })}
                  />
                  <p className="b2-meta">
                    Providers are placeholders until integration feasibility is verified.
                  </p>
                  {view === "integration-disconnected" && (
                    <Notice tone="warning">
                      <strong>Dialer disconnected since Nov 29, 11:15</strong>
                      <p>
                        New calls are not arriving. Existing analysis is unchanged, and counts after
                        Nov 29 are incomplete.
                      </p>
                      {sourceLink("Reconnect", "connect-source", "dialer")}
                      <Go area="calls" view="import">
                        Upload recordings instead
                      </Go>
                    </Notice>
                  )}
                  <Go area="states" view="health">
                    Source health
                  </Go>
                </>
              )}
            </>
          ) : tab === "Workspaces" ? (
            <>
              <h1>Workspaces</h1>
              <SpecimenTable
                headers={["Workspace", "Teams", "Members", "Status"]}
                rows={[
                  ["Northline Insurance Sales", "1", "9", "Active"],
                  ["Northline Renewals", "0", "0", "Setup not finished"],
                ]}
              />
              {action("Review workspace creation draft")}
              <p>Switch workspace from the account menu. Data never crosses workspaces.</p>
            </>
          ) : tab === "Audit log" ? (
            <>
              <h1>Audit log</h1>
              <p className="b2-meta">Illustrative events · retention to be confirmed</p>
              <Field label="Filter audit events">
                <select value={auditFilter} onChange={(e) => setAuditFilter(e.target.value)}>
                  {["All events", "Taylor Brooks", "System", "Admin"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <SpecimenTable
                headers={["When", "Who", "Action", "Object"]}
                rows={auditSpecimen.filter(
                  (r) => auditFilter === "All events" || r[1] === auditFilter,
                )}
              />
              {action("Review export log draft")}
            </>
          ) : tab === "Notifications" ? (
            <>
              <h1>Notifications</h1>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  draft("Notification preferences");
                }}
              >
                <SpecimenTable
                  headers={["Event", "In app", "Email", "Chat message"]}
                  rows={[
                    "Weekly report ready",
                    "Monitored behavior crosses your level",
                    "Exchange requires review",
                    "Processing failed",
                    "Representative disputes a finding",
                  ].map((event) => [
                    event,
                    ...["In app", "Email", "Chat message"].map((channel) => (
                      <input
                        type="checkbox"
                        aria-label={`${event} · ${channel}`}
                        defaultChecked={channel === "In app"}
                      />
                    )),
                  ])}
                />
                <Action type="submit" primary>
                  Review preference draft
                </Action>
              </form>
            </>
          ) : tab === "Account" ? (
            <>
              <h1>Account</h1>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  draft("Account preferences");
                }}
              >
                <Field label="Full name">
                  <input required defaultValue="Taylor Brooks" />
                </Field>
                <Field label="Work email">
                  <input type="email" required defaultValue="taylor.brooks@northline.example" />
                </Field>
                <Field label="Time zone">
                  <select>
                    <option>America/New_York</option>
                    <option>Etc/UTC</option>
                    <option>Europe/London</option>
                  </select>
                </Field>
                <label className="b2-checkbox">
                  <input type="checkbox" />
                  Reduce motion
                </label>
                <label className="b2-checkbox">
                  <input type="checkbox" />
                  Increase contrast and reduce transparency
                </label>
                <Go area="states" view="reduced-motion">
                  Preview reduced motion
                </Go>
                <Action type="submit" primary>
                  Review account draft
                </Action>
              </form>
            </>
          ) : tab === "Security" ? (
            <>
              <h1>Security</h1>
              <Section title="Two-step verification">
                <p>
                  Use the existing secure settings to change credentials or enroll an authenticator.
                </p>
                <a className="b2-link" href="/app/settings?tab=security">
                  Open secure account settings
                </a>
              </Section>
              <Section title="Signed-in sessions · illustrative">
                <SpecimenTable
                  headers={["Device", "Location", "Last active", "Action"]}
                  rows={[
                    ["This browser", "Approximate: Florida", "Now", "—"],
                    [
                      "Phone app",
                      "Approximate: Florida",
                      "Nov 28",
                      action("Review sign-out draft"),
                    ],
                  ]}
                />
              </Section>
              <Notice>No password, authenticator or real session has been modified.</Notice>
            </>
          ) : tab === "Data controls" ? (
            <>
              <h1>Data controls</h1>
              <Field label="Keep recordings for">
                <select>
                  <option>12 months</option>
                </select>
              </Field>
              <Field label="Keep transcripts for">
                <select>
                  <option>24 months</option>
                </select>
              </Field>
              <label className="b2-checkbox">
                <input type="checkbox" defaultChecked />
                Remove buyer identifiers from shared examples
              </label>
              <label className="b2-checkbox">
                <input type="checkbox" defaultChecked />
                Require consent confirmation on upload
              </label>
              <div className="b2-actions">
                {action("Review data export draft")}
                <Action
                  onClick={() => {
                    setDeleteText("");
                    setDeleting(true);
                  }}
                >
                  Delete a conversation…
                </Action>
              </div>
              <Notice tone="warning">
                Retention values are placeholders. Legal and privacy requirements must set them.
              </Notice>
              {action("Review retention draft")}
            </>
          ) : tab === "Billing" ? (
            <>
              <h1>
                {view === "plans" ? "Plans" : view === "subscription" ? "Subscription" : "Billing"}
              </h1>
              {view === "plans" || view === "subscription" ? (
                <>
                  <Notice tone="warning">
                    Plans and prices are not decided. Layout only; no displayed draft amount is an
                    available offer.
                  </Notice>
                  <SpecimenTable
                    headers={["Plan", "Seats", "Analyzed minutes", "Action"]}
                    rows={(view === "plans"
                      ? ["Free [name]", "Starter [name]", "Growth [name]", "Scale [name]"]
                      : ["Current plan [placeholder]", "Higher plan [placeholder]"]
                    ).map((p, i) => [
                      p,
                      "[n]",
                      "[n] per month",
                      i === 0 ? "Current [placeholder]" : action("Review plan draft"),
                    ])}
                  />
                </>
              ) : (
                <>
                  <SpecimenTable
                    headers={["Plan", "Seats", "Billing contact"]}
                    rows={[["Pilot · terms to be confirmed", "9 of 10 used", "Taylor Brooks"]]}
                  />
                  <Section title="Invoices">
                    <p>
                      No invoices yet. Pricing and billing capability are not defined, so no amounts
                      are shown.
                    </p>
                  </Section>
                  <Go area="admin" view="plans">
                    Compare plans
                  </Go>
                  <Go area="admin" view="subscription">
                    Subscription
                  </Go>
                </>
              )}
              <a className="b2-link" href="/app/billing">
                Existing billing page
              </a>
            </>
          ) : (
            <>
              <h1>Organization</h1>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  draft("Organization settings");
                }}
              >
                <Field label="Organization name">
                  <input required defaultValue="Northline" />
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
                <Action type="submit" primary>
                  Review settings draft
                </Action>
              </form>
            </>
          )}
          {reviewed && <p role="status">Draft reviewed locally. No backend changes were saved.</p>}
        </div>
      </div>
      <Modal
        title="Invite people"
        description="Review an invitation draft; no email is sent."
        open={invite}
        onClose={() => setInvite(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            draft("Invitation draft");
            setInvite(false);
          }}
        >
          <Field label="Invitee email">
            <input type="email" required placeholder="person@example.com" />
          </Field>
          <Field label="Invitation role">
            <select>
              <option>Representative</option>
              <option>Manager</option>
              <option>Admin</option>
            </select>
          </Field>
          <Action type="submit" primary>
            Review invitation draft
          </Action>
        </form>
      </Modal>
      <Modal
        title="Delete 1 call permanently?"
        description="Acme · Discovery · 28:14. A real deletion would remove the recording, transcript and findings. It cannot be undone."
        open={deleting}
        onClose={() => {
          setDeleting(false);
          setDeleteText("");
        }}
      >
        <Notice>
          Demonstration only: no deletion adapter is connected. Stored report snapshots remain
          immutable; production deletion/redaction policy needs backend review.
        </Notice>
        <Field label="Type DELETE to confirm">
          <input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
        </Field>
        <div className="b2-actions">
          <Action onClick={() => setDeleting(false)}>Keep call</Action>
          <Action
            disabled={deleteText !== "DELETE"}
            onClick={() => {
              draft("Deletion request");
              setDeleting(false);
            }}
          >
            Review deletion draft
          </Action>
        </div>
      </Modal>
    </>
  );
}
