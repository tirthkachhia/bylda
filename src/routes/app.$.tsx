import { createFileRoute, redirect } from "@tanstack/react-router";
// Older bookmarks outside the supported workspace share a single redirect.
export const Route = createFileRoute("/app/$")({
  beforeLoad: () => {
    throw redirect({ to: "/app", replace: true });
  },
});
