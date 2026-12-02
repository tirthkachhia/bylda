import { createFileRoute } from "@tanstack/react-router";
import { ConnectedWorkspace } from "@/components/bylda-v2/ConnectedWorkspace";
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
  const search = Route.useSearch();
  if (["access", "onboarding", "states", "index"].includes(search.area))
    return (
      <p>
        This review specimen is available only in the development demonstration.{" "}
        <a href="/app/v2">Return to your workspace</a>.
      </p>
    );
  return <ConnectedWorkspace location={search as LocationState} />;
}
