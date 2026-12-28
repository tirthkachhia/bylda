import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { ArrowRight, ChevronDown } from "lucide-react";
import { WorkspacePicker } from "@/components/app/WorkspacePicker";
import { LiveInvitations } from "@/components/bylda-v2/live/LiveInvitations";
import { AuthShell, Field } from "./auth.sign-in";
import { invokeEdge } from "@/lib/invokeEdge";
import "@/styles/workspace-setup.css";

export const Route = createFileRoute("/onboarding")({ component: WorkspaceSetup });
function WorkspaceSetup() {
  const {
    user,
    currentOrgId,
    currentOrg,
    profile,
    refreshProfile,
    switchWorkspace,
    signOut,
    loading,
  } = useAuth();
  const owner = !!user && currentOrg?.owner_id === user.id;
  const ready = !!currentOrgId && !!currentOrg && (!owner || profile?.onboarding_complete);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [teamSize, setTeamSize] = useState("");
  const [industry, setIndustry] = useState("");
  const [salesMotion, setSalesMotion] = useState("");
  const [salesRole, setSalesRole] = useState("");
  const [pending, setPending] = useState<"upload" | "setup" | "signout" | null>(null);
  const busy = !!pending;
  const [error, setError] = useState<string | null>(null);
  async function submit(next: "upload" | "setup") {
    if (!name.trim() || !user || busy || (currentOrgId && !owner)) return;
    setPending(next);
    setError(null);
    try {
      const saved = await invokeEdge<{ ok: boolean; organization_id: string }>(
        "complete-onboarding",
        {
          organization_id: currentOrgId,
          mode: "operate",
          answers: {
            business_name: name.trim(),
            team_size: teamSize.trim(),
            industry: industry.trim(),
            sales_motion: salesMotion,
            sales_role: salesRole,
          },
        },
        { retries: 0 },
      );
      if (
        !saved?.ok ||
        !saved.organization_id ||
        (currentOrgId && saved.organization_id !== currentOrgId)
      )
        throw new Error("We couldn’t confirm this workspace. Refresh and check your account.");
      await switchWorkspace(saved.organization_id);
      await refreshProfile();
      if (next === "setup") await navigate({ to: "/setup/$step", params: { step: "methodology" } });
      else
        await navigate({
          to: "/app/v2",
          search: { area: "calls", view: "import", id: undefined },
          replace: true,
        });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Workspace could not be created");
    } finally {
      setPending(null);
    }
  }
  async function leave() {
    setPending("signout");
    setError(null);
    try {
      await signOut();
      await navigate({ to: "/auth/sign-in", replace: true });
    } catch {
      setError("Couldn’t sign out. Try again.");
    } finally {
      setPending(null);
    }
  }

  const title =
    loading || !user || (currentOrgId && !currentOrg)
      ? "Welcome to Bylda"
      : ready
        ? currentOrg?.name || "Your workspace"
        : "Set up your workspace";
  return (
    <AuthShell
      screen="setup-workspace"
      title={title}
      subtitle={ready ? "Your workspace is ready." : undefined}
      action={
        user && (
          <>
            <span>{user.email}</span>
            <button
              className="setup-signout"
              type="button"
              disabled={busy}
              onClick={() => void leave()}
            >
              Sign out
            </button>
          </>
        )
      }
    >
      {!loading && user && !busy && <LiveInvitations compact />}
      {loading ? (
        <p role="status">Loading your account…</p>
      ) : !user ? (
        <Link className="figma-button page30-primary" to="/auth/sign-in">
          Sign in to continue
        </Link>
      ) : currentOrgId && !currentOrg ? (
        <p role="alert">
          Workspace details could not load.{" "}
          <button className="underline" onClick={() => void refreshProfile()}>
            Check again
          </button>
        </p>
      ) : ready ? (
        <div className="setup-actions">
          <Link className="figma-button page30-primary" to="/app">
            Open workspace <ArrowRight size={17} aria-hidden />
          </Link>
          {owner && (
            <>
              <Link
                className="figma-button"
                to="/app/v2"
                search={{ area: "calls", view: "import", id: undefined }}
              >
                Import calls
              </Link>
              <Link viewTransition={false} to="/setup/$step" params={{ step: "methodology" }}>
                Coaching and team setup
              </Link>
            </>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const button = (e.nativeEvent as SubmitEvent).submitter;
            void submit(button?.getAttribute("value") === "setup" ? "setup" : "upload");
          }}
        >
          <Field label="Workspace name">
            <input
              autoComplete="organization"
              placeholder="Company or team name"
              pattern=".*\S.*"
              title="Enter a workspace name"
              maxLength={120}
              required
              disabled={busy}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <details className="setup-details">
            <summary>
              Team details <span>(optional)</span>
              <ChevronDown size={16} aria-hidden />
            </summary>
            <div className="setup-fields">
              <Field label="Team size">
                <input
                  disabled={busy}
                  value={teamSize}
                  onChange={(e) => setTeamSize(e.target.value)}
                  placeholder="e.g. 10"
                />
              </Field>
              <Field label="Industry">
                <input
                  disabled={busy}
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="e.g. Software"
                />
              </Field>
              <Field label="Sales motion">
                <select
                  disabled={busy}
                  value={salesMotion}
                  onChange={(e) => setSalesMotion(e.target.value)}
                >
                  <option value="">Select motion</option>
                  {[
                    "Inbound",
                    "Outbound",
                    "Mid-market",
                    "Enterprise",
                    "Transactional",
                    "Renewal / expansion",
                  ].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </Field>
              <Field label="Your role">
                <select
                  disabled={busy}
                  value={salesRole}
                  onChange={(e) => setSalesRole(e.target.value)}
                >
                  <option value="">Select role</option>
                  {[
                    "Sales manager",
                    "VP / Head of sales",
                    "RevOps / enablement",
                    "Founder",
                    "Rep",
                  ].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </Field>
            </div>
          </details>
          <div className="setup-actions">
            <button type="submit" value="upload" disabled={busy}>
              {pending === "upload" ? (
                "Saving workspace…"
              ) : (
                <>
                  Save and import calls <ArrowRight size={17} aria-hidden />
                </>
              )}
            </button>
            <button type="submit" className="setup-secondary" value="setup" disabled={busy}>
              {pending === "setup" ? "Saving workspace…" : "Set up coaching first"}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="setup-error">
          {error}
        </p>
      )}
      {!loading && user && !busy && (
        <div className="setup-switch">
          <WorkspacePicker onlyAlternatives label="Switch workspace" />
        </div>
      )}
    </AuthShell>
  );
}
