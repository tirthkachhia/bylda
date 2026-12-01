import { useMemo } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ByldaWorkspace } from "@/components/bylda-v2/ByldaWorkspace";
import { createDemoService } from "@/lib/bylda-v2/demo-service";
import type { LocationState } from "@/components/bylda-v2/context";
export const Route = createFileRoute("/frontend-v2")({
  validateSearch: (search: Record<string, unknown>) => ({
    area: typeof search.area === "string" ? search.area : "home",
    view: typeof search.view === "string" && search.view.trim() ? search.view : undefined,
    id: typeof search.id === "string" && search.id.trim() ? search.id : undefined,
    node: typeof search.node === "string" && search.node.trim() ? search.node : undefined,
    role: search.role === "representative" ? ("representative" as const) : ("manager" as const),
  }),
  component: FrontendPreview,
});
function FrontendPreview() {
  const search = Route.useSearch(),
    navigate = useNavigate(),
    service = useMemo(() => createDemoService(search.role), [search.role]);
  if (!import.meta.env.DEV)
    return (
      <main>
        <h1>Development preview unavailable</h1>
        <p>
          This demonstration is available only in local development.{" "}
          <a href="/auth/sign-in">Sign in to Bylda</a>.
        </p>
      </main>
    );
  return (
    <ByldaWorkspace
      key={search.role}
      service={service}
      role={search.role}
      location={search as LocationState}
      onNavigate={(location) =>
        void navigate({
          to: "/frontend-v2",
          search: {
            area: location.area,
            view: location.view,
            id: location.id,
            node: location.node,
            role: search.role,
          },
        })
      }
    />
  );
}
