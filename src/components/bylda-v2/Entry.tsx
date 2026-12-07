import { useState } from "react";
import { useWorkspace } from "./context";
import { Action, Field, Go, Notice } from "./primitives";
const accessTitles: Record<string, string> = {
  "sign-in": "Sign in",
  error: "Sign in",
  register: "Create your Bylda account",
  verify: "Verify your email",
  resent: "Verify your email",
  recovery: "Reset your password",
  sent: "Check your email",
  password: "Set a new password",
  invitation: "Join Northline on Bylda",
  expired: "This invitation has expired",
  denied: "You do not have access to this",
  session: "Your session ended",
  mfa: "Two-step verification",
  "mfa-error": "Two-step verification",
  "recovery-code": "Use a recovery code",
};
export function Access() {
  const { location, go, service } = useWorkspace(),
    view = location.view ?? "sign-in";
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [name, setName] = useState(""),
    [code, setCode] = useState(""),
    [error, setError] = useState(""),
    [accepted, setAccepted] = useState(false);
  const signIn = ["sign-in", "error", "session"].includes(view),
    passwordField = signIn || ["register", "password", "invitation"].includes(view),
    emailField = signIn || ["register", "recovery"].includes(view);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (service.mode !== "demo") {
      setError("Use the existing authentication page. No authentication request was made.");
      return;
    }
    if (view === "password" && password !== confirm) {
      setError("Passwords must match.");
      return;
    }
    if (["mfa", "mfa-error"].includes(view) && !/^\d{6}$/.test(code)) {
      setError("Enter a 6-digit authenticator code.");
      return;
    }
    if (view === "recovery-code" && !/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(code)) {
      setError("Enter a recovery code in XXXX-XXXX format.");
      return;
    }
    if (signIn || view === "mfa" || view === "mfa-error" || view === "recovery-code") {
      go("home");
      return;
    }
    if (view === "register") go("access", "verify");
    else if (view === "recovery") go("access", "sent");
    else if (view === "password") go("access", "sign-in");
    else if (view === "invitation") go("onboarding", "rep-first");
  }
  return (
    <div className={signIn ? "b2-access-layout" : "b2-access-layout b2-access-centered"}>
      {signIn && (
        <section className="b2-entry-message">
          <h1>Understand your sales team without listening to every call.</h1>
          <p>Behaviors, the evidence behind them, and what changed.</p>
        </section>
      )}
      <section className="b2-entry-card">
        <strong className="b2-wordmark">
          <img src="/figma/bylda-mark.svg" alt="" width={22} height={22} />
          Bylda
        </strong>
        <h1>{accessTitles[view] ?? accessTitles["sign-in"]}</h1>
        {service.mode === "demo" && (
          <Notice>
            Interactive demonstration. No account, session, email or invitation is created.
          </Notice>
        )}
        {view === "error" && (
          <Notice tone="error">Email or password does not match. Try again or reset it.</Notice>
        )}
        {view === "session" && (
          <p>Sign in again to return to where you were. Unsent changes stay in this tab.</p>
        )}
        {["verify", "resent"].includes(view) ? (
          <>
            <p>Check your inbox for the verification link.</p>
            <Notice>
              {view === "resent"
                ? "Demonstration resend state. No email was sent."
                : "A production link must be verified by the existing authentication service."}
            </Notice>
            <Action primary onClick={() => go("onboarding", "organization")}>
              Preview verified state
            </Action>
            <Action onClick={() => go("access", "resent")}>Preview resend state</Action>
          </>
        ) : view === "sent" ? (
          <>
            <p>
              If that address has an account, a reset link is on its way. It expires after 30
              minutes.
            </p>
            <Notice>Demonstration only. No reset link was sent.</Notice>
            <Action onClick={() => go("access", "password")}>Preview reset form</Action>
          </>
        ) : view === "expired" ? (
          <>
            <p>Invitations are valid for a limited time. No account was created.</p>
            <Notice>Ask the person who invited you to send a new invitation.</Notice>
            <Go area="access" view="sign-in">
              Sign in with an existing account
            </Go>
          </>
        ) : view === "denied" ? (
          <>
            <p>
              This conversation belongs to another representative and has not been shared with you.
            </p>
            <Go area="home">Back to your home</Go>
          </>
        ) : (
          <form onSubmit={submit}>
            {["register", "invitation"].includes(view) && (
              <Field label="Full name">
                <input
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
            )}
            {emailField && (
              <Field label="Work email">
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
            )}
            {passwordField && (
              <Field label={view === "password" ? "New password" : "Password"}>
                <input
                  type="password"
                  autoComplete={signIn ? "current-password" : "new-password"}
                  required
                  minLength={signIn ? 1 : 12}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
            )}
            {view === "password" && (
              <Field label="Confirm password">
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={12}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </Field>
            )}
            {["mfa", "mfa-error", "recovery-code"].includes(view) && (
              <>
                <p>
                  {view === "recovery-code"
                    ? "Each recovery code works once."
                    : "Enter the 6-digit code from your authenticator app."}
                </p>
                <Field label={view === "recovery-code" ? "Recovery code" : "Verification code"}>
                  <input
                    inputMode={view === "recovery-code" ? "text" : "numeric"}
                    autoComplete="one-time-code"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    maxLength={view === "recovery-code" ? 9 : 6}
                  />
                </Field>
                {view === "mfa-error" && (
                  <Notice tone="error">That code did not match. 4 attempts left.</Notice>
                )}
                <Go area="access" view={view === "recovery-code" ? "mfa" : "recovery-code"}>
                  {view === "recovery-code" ? "Back to authenticator code" : "Use a recovery code"}
                </Go>
              </>
            )}
            {view === "register" && (
              <label className="b2-checkbox">
                <input
                  type="checkbox"
                  required
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                />
                I accept the terms and privacy notice
              </label>
            )}
            {signIn && (
              <div className="b2-toolbar">
                <label className="b2-checkbox">
                  <input type="checkbox" />
                  Keep me signed in
                </label>
                <Go area="access" view="recovery">
                  Forgot password?
                </Go>
              </div>
            )}
            {error && <Notice tone="error">{error}</Notice>}
            <Action primary type="submit">
              {service.mode === "demo"
                ? "Continue demonstration"
                : view === "register"
                  ? "Create account"
                  : "Continue"}
            </Action>
          </form>
        )}
        <div className="b2-entry-footer">
          <Go area="access" view={signIn ? "register" : "sign-in"}>
            {signIn ? "Create an account" : "Back to sign in"}
          </Go>
          <a href="/auth/sign-in" className="b2-link">
            Open existing secure sign-in ›
          </a>
        </div>
      </section>
    </div>
  );
}
const steps = [
  "organization",
  "workspace",
  "team",
  "roles",
  "sources",
  "import",
  "processing",
  "first-value",
];
export function Onboarding() {
  const { location, go, data, service, notify } = useWorkspace(),
    step = location.view ?? "organization",
    index = steps.indexOf(step),
    [emails, setEmails] = useState(""),
    [file, setFile] = useState<File | null>(null),
    [consent, setConsent] = useState(false),
    [error, setError] = useState(""),
    [organization, setOrganization] = useState("Northline"),
    [team, setTeam] = useState("Inside sales"),
    [zone, setZone] = useState("America/New_York");
  const titles: Record<string, string> = {
    organization: "Set up your organization",
    workspace: "Set up the workspace",
    team: "Invite your representatives",
    roles: "Assign roles",
    sources: "Connect a conversation source",
    import: "Add your first conversation",
    processing: "Analyzing your conversation",
    "first-value": "One thing worth checking this week",
    "rep-first": "This is your development space, not a scorecard.",
    "import-error": "One file could not be imported",
  };
  function next(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (
      step === "team" &&
      emails
        .split(",")
        .filter((x) => x.trim())
        .some((x) => !/^\S+@\S+\.\S+$/.test(x.trim()))
    ) {
      setError("Correct the invalid email addresses before continuing.");
      return;
    }
    if (step === "import" && (!file || !consent)) {
      setError("Choose a file and confirm your right to analyze it.");
      return;
    }
    go("onboarding", steps[Math.min(index + 1, steps.length - 1)]);
  }
  return (
    <div className="b2-onboarding-layout">
      <section className="b2-entry-card b2-onboarding-card">
        <strong className="b2-wordmark">Bylda</strong>
        <p className="b2-meta">
          Step {Math.max(index, 0) + 1} · Organization › Workspace › Team › Roles › Sources › First
          conversation › First intelligence
        </p>
        <h1>{titles[step] ?? titles.organization}</h1>
        <Notice>
          Demonstration setup. Nothing is provisioned, invited, uploaded or processed.
        </Notice>
        <form onSubmit={next}>
          {step === "organization" ? (
            <>
              <p>This scopes who can see which conversations.</p>
              <Field label="Organization name">
                <input
                  required
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                />
              </Field>
              <Field label="Team name">
                <input required value={team} onChange={(e) => setTeam(e.target.value)} />
              </Field>
              <Field label="Sales context">
                <select>
                  <option>Insurance · phone sales</option>
                  <option>General sales</option>
                </select>
              </Field>
              <Field label="Time zone">
                <select value={zone} onChange={(e) => setZone(e.target.value)}>
                  <option>America/New_York</option>
                  <option>Etc/UTC</option>
                </select>
              </Field>
            </>
          ) : step === "workspace" ? (
            <>
              <Field label="Workspace name">
                <input required defaultValue={`${organization} Insurance Sales`} />
              </Field>
              <Field label="Conversation type">
                <select>
                  <option>Inbound phone sales</option>
                  <option>Discovery meetings</option>
                </select>
              </Field>
              <p>Who can listen: team managers and the representative on the call.</p>
              <Notice>
                Retention needs the existing organization policy. No retention setting is changed.
              </Notice>
            </>
          ) : step === "team" ? (
            <>
              <Field label="Email addresses">
                <textarea
                  value={emails}
                  onChange={(e) => setEmails(e.target.value)}
                  placeholder="name@example.com, other@example.com"
                />
              </Field>
              <p>Separate with commas. Invitations expire and may be reissued.</p>
            </>
          ) : step === "roles" ? (
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Can see</th>
                </tr>
              </thead>
              <tbody>
                {data.people.slice(0, 4).map((p) => (
                  <tr key={p.id}>
                    <th>{p.name}</th>
                    <td>
                      <select aria-label={`Role for ${p.name}`}>
                        <option>Representative</option>
                        <option>Manager</option>
                      </select>
                    </td>
                    <td>Own + shared examples</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : step === "sources" ? (
            <>
              {["Dialer / phone system", "Video meetings", "CRM outcomes", "Upload files"].map(
                (s) => (
                  <div className="b2-list-row" key={s}>
                    <span>{s}</span>
                    <Action
                      onClick={() =>
                        notify(
                          "Source connection requires the existing integration flow. No connection was created.",
                        )
                      }
                    >
                      {s === "Upload files" ? "Use upload" : "Connect"}
                    </Action>
                  </div>
                ),
              )}
            </>
          ) : step === "import" ? (
            <>
              <Field label="Audio or transcript">
                <input
                  type="file"
                  accept=".mp3,.wav,.m4a,.txt,.vtt"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </Field>
              <label className="b2-checkbox">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                I have the right to analyze this recording.
              </label>
              <p>{file?.name}</p>
            </>
          ) : step === "processing" ? (
            <>
              <p>Illustrative processing stages. No file was uploaded.</p>
              <ol className="b2-processing-list">
                <li>Upload received</li>
                <li>Transcript prepared</li>
                <li>Speakers separated</li>
                <li>Behaviors being identified</li>
                <li>Findings and evidence</li>
              </ol>
              <p className="b2-meta">Static stage specimen; no actual job is running.</p>
            </>
          ) : step === "import-error" ? (
            <>
              <Notice tone="error">
                One channel only. Upload a stereo export or a transcript.
              </Notice>
              <Action onClick={() => go("onboarding", "import")}>Replace file</Action>
            </>
          ) : (
            <>
              <h2 className="b2-editorial">
                Price objections are often answered before the concern is clear.
              </h2>
              <p>
                Observed in 7 of 11 price objections · developing evidence · outcome missing for 4
                calls
              </p>
              <p>
                Bylda shows what you did well, what to try differently, and the evidence behind each
                observation. You can disagree and request review.
              </p>
              <Go area="call" id="acme">
                Listen to the moment
              </Go>
              <Action primary onClick={() => go("home")}>
                Go to home
              </Action>
            </>
          )}
          {error && <Notice tone="error">{error}</Notice>}
          {index >= 0 && index < steps.length - 1 && (
            <div className="b2-actions">
              <Action onClick={() => go("onboarding", steps[Math.max(0, index - 1)])}>Back</Action>
              <Action primary type="submit">
                {step === "team"
                  ? "Validate invitations"
                  : step === "processing"
                    ? "Preview first intelligence"
                    : "Continue demonstration"}
              </Action>
            </div>
          )}
        </form>
        <div className="b2-entry-footer">
          <Action
            onClick={() => {
              notify("Setup draft remains in this page only. No organization was created.");
              go("home");
            }}
          >
            Finish later
          </Action>
        </div>
      </section>
    </div>
  );
}
