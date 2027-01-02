import {
  createFileRoute,
  Link,
  Navigate,
  Outlet,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";

import { useEffect, useState } from "react";
import { ManagerOAuthReturn } from "@/components/app/ManagerOAuthReturn";
import { managerOAuthPending } from "@/lib/workspace-view-session";
import { AuthenticatorGate } from "@/components/app/AuthenticatorGate";
import { ConnectedWorkspace } from "@/components/bylda-v2/ConnectedWorkspace";
import { retainedArea, redesignedDestination } from "@/lib/bylda-v2/legacy-navigation";

import { useAuth } from "@/lib/auth";
import { saveLastAppPath } from "@/lib/session-restore";
import { WorkspaceViewProvider } from "@/lib/workspace-view";

export const Route = createFileRoute("/app")({
  component: ProtectedAppLayout,
});

function ProtectedAppLayout() {
  const { user, profile, currentOrg, loading } = useAuth();
  const checkingManager = !!user && managerOAuthPending();
  const needsSetup =
    !checkingManager &&
    !!user &&
    currentOrg?.owner_id === user.id &&
    profile?.onboarding_complete === false;
  const navigate = useNavigate();
  const location = useRouterState({ select: (state) => state.location });
  const [slowSession, setSlowSession] = useState(false);
  useEffect(() => {
    if (!loading) {
      setSlowSession(false);
      return;
    }
    const timer = setTimeout(() => setSlowSession(true), 15000);
    return () => clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    if (loading || user || !/^\/app(?:\/|$)/.test(location.pathname)) return;
    const redirectTo = `${location.pathname}${location.searchStr}${location.hash}`;
    void navigate({
      to: "/auth/sign-in",
      search: { redirect: redirectTo } as never,
      replace: true,
    });
  }, [loading, location.hash, location.pathname, location.searchStr, navigate, user]);
  useEffect(() => {
    if (!loading && needsSetup) void navigate({ to: "/onboarding", replace: true });
  }, [loading, needsSetup, navigate]);

  if (loading || !user || needsSetup) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-by-surface-canvas text-sm text-by-text-secondary figma-surface">
        {slowSession ? (
          <div className="figma-panel max-w-sm space-y-4 p-6 text-center">
            <h1 className="text-lg font-semibold">Your session is taking longer than expected</h1>
            <p>
              We have not loaded your workspace yet. Retry the connection, or open sign-in to
              recover your session.
            </p>
            <button className="figma-button" onClick={() => window.location.reload()}>
              Retry connection
            </button>
            <Link className="block underline" to="/auth/sign-in">
              Open sign-in
            </Link>
          </div>
        ) : (
          "Loading your workspace…"
        )}
      </div>
    );
  }

  return (
    <AuthenticatorGate>
      {checkingManager ? (
        <ManagerOAuthReturn userId={user.id} />
      ) : (
        <WorkspaceViewProvider>
          <AppLayout />
        </WorkspaceViewProvider>
      )}
    </AuthenticatorGate>
  );
}

function AppLayout() {
  const location = useRouterState({ select: (state) => state.location });
  const path = location.pathname;
  useEffect(() => {
    saveLastAppPath(path);
  }, [path]);
  // V2 supplies its own presentation shell inside the same existing auth/MFA gates.
  if (path === "/app/v2") return <Outlet />;
  const destination = redesignedDestination(path, location.search as Record<string, unknown>);
  if (destination)
    return (
      <Navigate
        to="/app/v2"
        search={{
          area: destination.area,
          view: destination.view,
          id: destination.id,
          q: destination.q,
          repId: destination.repId,
        }}
        replace
      />
    );
  return (
    <ConnectedWorkspace location={{ area: retainedArea(path) }}>
      <Outlet />
    </ConnectedWorkspace>
  );
}
