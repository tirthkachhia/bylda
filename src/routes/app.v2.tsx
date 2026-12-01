import { useMemo } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { useCoachingWorkspaceAccess } from "@/lib/coaching/workspace-access";
import { createLiveService } from "@/lib/bylda-v2/live-service";
import { ByldaWorkspace } from "@/components/bylda-v2/ByldaWorkspace";
import type { LocationState } from "@/components/bylda-v2/context";
export const Route = createFileRoute("/app/v2")({
  validateSearch: (search: Record<string, unknown>) => ({
    area: typeof search.area === "string" ? search.area : "home",
    view: typeof search.view === "string" && search.view.trim() ? search.view : undefined,
    id: typeof search.id === "string" && search.id.trim() ? search.id : undefined,
  }),
  component: LiveV2,
});
function LiveV2() {
  const { currentOrgId, user } = useAuth(),
    access = useCoachingWorkspaceAccess(),
    search = Route.useSearch(),
    navigate = useNavigate();
  const service = useMemo(
    () => createLiveService(currentOrgId ?? "", access.rep?.id ?? null, access.manager, user?.id),
    [currentOrgId, access.rep?.id, access.manager, user?.id],
  );
  if (access.pending) return <p role="status">Checking workspace access…</p>;
  if (access.error)
    return (
      <div role="alert">
        Workspace access could not load. <button onClick={() => void access.retry()}>Retry</button>
      </div>
    );
  if (!access.manager && !access.rep)
    return <p>Your account is not linked to an authorized representative.</p>;
  if (["access", "onboarding", "states", "index"].includes(search.area))
    return (
      <p>
        This review specimen is available only in the development demonstration.{" "}
        <a href="/app/v2">Return to your workspace</a>.
      </p>
    );
  return (
    <ByldaWorkspace
      key={`${currentOrgId}:${user?.id}:${access.manager}:${access.rep?.id}`}
      service={service}
      role={access.manager ? "manager" : "representative"}
      personalId={access.rep?.id ?? ""}
      location={search as LocationState}
      onNavigate={(location) =>
        void navigate({
          to: "/app/v2",
          search: { area: location.area, view: location.view, id: location.id },
        })
      }
    />
  );
}
