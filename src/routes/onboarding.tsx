import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { Page30SetupLayout } from "@/components/app/Page30SetupLayout";
import { WorkspacePicker } from "@/components/app/WorkspacePicker";
import { LiveInvitations } from "@/components/bylda-v2/live/LiveInvitations";
import { Field } from "./auth.sign-in";
import { invokeEdge } from "@/lib/invokeEdge";
export const Route = createFileRoute("/onboarding")({ component: WorkspaceSetup });
function WorkspaceSetup() {
  const { user, currentOrgId, currentOrg, profile, refreshProfile, switchWorkspace, loading } =
    useAuth();
  const owner = !!user && currentOrg?.owner_id === user.id;
  const ready = !!currentOrgId && !!currentOrg && (!owner || profile?.onboarding_complete);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [teamSize, setTeamSize] = useState("");
  const [industry, setIndustry] = useState("");
  const [salesMotion, setSalesMotion] = useState("");
  const [salesRole, setSalesRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(next: "upload" | "setup") {
    if (!name.trim() || !user || busy || (currentOrgId && !owner)) return;
    setBusy(true);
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
      setBusy(false);
    }
  }
  return (
    <Page30SetupLayout active="workspace" unlocked={Boolean(owner && ready)}>
      <section className="page30-glass page30-setup-panel">
        <p className="page30-label">Getting started</p>
        <h1>{ready ? currentOrg?.name || "Welcome to Bylda" : "Welcome to Bylda"}</h1>
        {!loading && user && !busy && (
          <div className="grid gap-4 mb-4">
            <LiveInvitations compact />
            <WorkspacePicker onlyAlternatives />
          </div>
        )}
        {loading ? (
          <p role="status">Loading your account…</p>
        ) : !user ? (
          <Link className="figma-button" to="/auth/sign-in">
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
          <>
            <p className="mb-5 text-sm">Your workspace is ready.</p>
            <div className="page30-home-actions">
              <Link className="figma-button page30-primary" to="/app">
                Open workspace
              </Link>
              {owner && (
                <>
                  <Link
                    className="figma-button page30-primary"
                    to="/app/crm/calls"
                    search={{ upload: true }}
                  >
                    Upload recordings
                  </Link>
                  <Link className="figma-button" to="/setup/$step" params={{ step: "methodology" }}>
                    Coaching and team setup
                  </Link>
                </>
              )}
            </div>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const button = (e.nativeEvent as SubmitEvent).submitter;
              void submit(button?.getAttribute("value") === "setup" ? "setup" : "upload");
            }}
          >
            <p className="page30-muted">
              Setting up your own team? Name the workspace to import calls or set up coaching. If
              you’re joining a team, use your invitation above or sign in with the invited email.
            </p>
            <Field label="Workspace name">
              <input
                autoComplete="organization"
                maxLength={120}
                required
                disabled={busy}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <details className="page30-disclosure page30-spring-disclosure">
              <summary>Optional team details</summary>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Team size">
                  <input
                    value={teamSize}
                    onChange={(e) => setTeamSize(e.target.value)}
                    placeholder="Team size"
                  />
                </Field>
                <Field label="Industry">
                  <input
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    placeholder="Industry"
                  />
                </Field>
              </div>
              <Field label="Primary sales motion">
                <div className="flex flex-wrap gap-2">
                  {[
                    "Inbound",
                    "Outbound",
                    "Mid-market",
                    "Enterprise",
                    "Transactional",
                    "Renewal / expansion",
                  ].map((t) => (
                    <button
                      type="button"
                      key={t}
                      className="figma-button"
                      aria-pressed={salesMotion === t}
                      onClick={() => setSalesMotion(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Your role">
                <div className="flex flex-wrap gap-2">
                  {[
                    "Sales manager",
                    "VP / Head of sales",
                    "RevOps / enablement",
                    "Founder",
                    "Rep",
                  ].map((t) => (
                    <button
                      type="button"
                      key={t}
                      className="figma-button"
                      aria-pressed={salesRole === t}
                      onClick={() => setSalesRole(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </Field>
            </details>
            {error && (
              <p role="alert" className="my-3 text-xs text-red-700">
                {error}
              </p>
            )}
            <div className="page30-home-actions">
              <button
                type="submit"
                value="upload"
                className="figma-button page30-primary"
                disabled={busy || !name.trim()}
              >
                {busy ? "Saving workspace…" : "Save and import calls"}
              </button>
              <button
                type="submit"
                value="setup"
                className="figma-button"
                disabled={busy || !name.trim()}
              >
                Coaching and team setup
              </button>
            </div>
            <div className="mt-4">
              <p className="text-xs">
                You can add reps and connect a CRM later. Saving a workspace sends no invitations.
              </p>
            </div>
          </form>
        )}
      </section>
    </Page30SetupLayout>
  );
}
