import type { LocationState } from "@/components/bylda-v2/context";

/** Keep saved detail links intact; send retired landing pages to the redesign. */
export function redesignedDestination(
  path: string,
  search: Record<string, unknown>,
): LocationState | null {
  switch (path.replace(/\/$/, "")) {
    case "/app":
      return { area: "home" };
    case "/app/crm/calls":
      if (search.callId || search.sourceError || (search.view && search.view !== "calls"))
        return null;
      return {
        area: "calls",
        view: search.upload ? "import" : undefined,
        ...(typeof search.repId === "string" ? { repId: search.repId } : {}),
        ...(typeof search.q === "string" ? { q: search.q } : {}),
      };
    case "/app/people":
      return { area: "people" };
    case "/app/insights":
      return { area: "intelligence" };
    case "/app/coaching":
      return search.assignment || search.view === "progress" ? null : { area: "development" };
    case "/app/reports":
      return search.report || search.reportId || search.focus || search.period
        ? null
        : { area: "reports" };
    default:
      return null;
  }
}
