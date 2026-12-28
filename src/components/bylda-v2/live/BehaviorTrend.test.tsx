import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { BehaviorTrend } from "./BehaviorTrend";

const scopes = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-query", () => ({
  useQueries: ({ queries }: { queries: unknown[] }) =>
    queries.map(() => ({ isPending: false, data: { rows: [] } })),
}));
vi.mock("@/lib/bylda-v2/canonical", () => ({ canonicalExplorerQuery: scopes }));
vi.mock("./QueryState", () => ({ QueryState: () => null }));

it("keeps a rep's same-day calls in weekly rates and uses adjacent two-week windows", () => {
  const until = "2026-12-28T20:18:32.400Z";
  renderToStaticMarkup(
    <BehaviorTrend
      org="org"
      repId="rep"
      behavior="discovery"
      days={60}
      until={until}
      onBehavior={() => {}}
    />,
  );
  expect(scopes.mock.calls).toEqual(
    [42, 28, 14, 0].map((back) => [
      "org",
      { repId: "rep", days: 7, until: new Date(Date.parse(until) - back * 86400000).toISOString() },
    ]),
  );
});
