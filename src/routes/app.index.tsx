import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/app/")({
  validateSearch: (search: Record<string, unknown>): { view?: "start" | "brief" | "coaching" } => ({
    view:
      search.view === "start" || search.view === "brief" || search.view === "coaching"
        ? search.view
        : undefined,
  }),
  beforeLoad: () => {
    throw redirect({
      to: "/app/v2",
      search: { area: "home", view: undefined, id: undefined },
      replace: true,
    });
  },
});
