import { useMemo, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useCoachingWorkspaceAccess } from "@/lib/coaching/workspace-access";
import { createLiveService } from "@/lib/bylda-v2/live-service";
import { WorkspacePicker } from "@/components/app/WorkspacePicker";
import { LiveInvitations } from "./live/LiveInvitations";
import { ByldaWorkspace } from "./ByldaWorkspace";
import type { LocationState } from "./context";
import { clearLastAppPath } from "@/lib/session-restore";

/** One presentation shell for V2 and retained account/source workflows. */
export function ConnectedWorkspace({
  location,
  children,
}: {
  location: LocationState;
  children?: ReactNode;
}) {
  const { currentOrgId, currentOrg, user, signOut } = useAuth(),
    access = useCoachingWorkspaceAccess(),
    navigate = useNavigate(),
    queryClient = useQueryClient();
  const service = useMemo(
    () => createLiveService(currentOrgId ?? "", access.rep?.id ?? null, access.manager, user?.id),
    [currentOrgId, access.rep?.id, access.manager, user?.id],
  );
  const leaveWorkspace = async () => {
    try {
      await signOut();
      clearLastAppPath();
      queryClient.clear();
      await navigate({ to: "/auth/sign-in", replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not sign out");
    }
  };
  if (access.pending) return <p role="status">Checking workspace access…</p>;
  if (access.error)
    return (
      <div role="alert">
        Workspace access could not load. <button onClick={() => void access.retry()}>Retry</button>
      </div>
    );
  if (!children && !access.manager && !access.rep)
    return (
      <main className="b2-root b2-auth" key={user?.id}>
        <div className="b2-access-layout b2-access-centered">
          <section className="b2-entry-card min-w-0" aria-labelledby="workspace-access-title">
            <h1 id="workspace-access-title">Open your workspace</h1>
            <div className="grid gap-5">
              <p>
                Your account isn’t linked to a representative in this workspace. Ask your manager
                for an invite or to link your profile.
              </p>
              {user && (
                <>
                  <WorkspacePicker />
                  <LiveInvitations />
                </>
              )}
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  className="b2-button"
                  onClick={() => window.location.reload()}
                >
                  Check access again
                </button>
                <button type="button" className="b2-link" onClick={() => void leaveWorkspace()}>
                  Sign out
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>
    );
  return (
    <ByldaWorkspace
      key={`${currentOrgId}:${user?.id}:${access.manager}:${access.rep?.id}`}
      service={service}
      role={access.manager ? "manager" : "representative"}
      personalId={access.rep?.id ?? ""}
      workspaceName={currentOrg?.name}
      location={location}
      onSignOut={leaveWorkspace}
      onNavigate={(next) =>
        void navigate({
          to: "/app/v2",
          // A full-page transition intercepts clicks on the persistent dock and new controls.
          viewTransition: false,
          search: { ...next, view: next.view, id: next.id },
        })
      }
    >
      {children}
    </ByldaWorkspace>
  );
}
