import { createFileRoute } from "@tanstack/react-router";
import { ConnectedWorkspace } from "@/components/bylda-v2/ConnectedWorkspace";
import type { LocationState } from "@/components/bylda-v2/context";
export const Route = createFileRoute("/app/v2")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...([30, 60, 90].includes(Number(search.days)) ? { days: Number(search.days) } : {}),
    ...(typeof search.behavior === "string" ? { behavior: search.behavior } : {}),
    area: typeof search.area === "string" ? search.area : "home",
    view: typeof search.view === "string" && search.view.trim() ? search.view : undefined,
    id: typeof search.id === "string" && search.id.trim() ? search.id : undefined,
    ...(typeof search.q === "string" ? { q: search.q.trim().slice(0, 200) } : {}),
    ...(typeof search.repId === "string" && search.repId.trim()
      ? { repId: search.repId.trim() }
      : {}),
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
