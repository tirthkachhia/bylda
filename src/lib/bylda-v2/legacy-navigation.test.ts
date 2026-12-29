import { describe, expect, it } from "vitest";
import { retainedArea, redesignedDestination } from "./legacy-navigation";

describe("retired workspace landing pages", () => {
  it.each([
    ["/app", "home"],
    ["/app/", "home"],
    ["/app/people", "people"],
    ["/app/insights", "intelligence"],
    ["/app/coaching", "development"],
    ["/app/reports", "reports"],
    ["/app/crm/calls", "calls"],
  ])("opens %s in the redesigned %s destination", (path, area) => {
    expect(redesignedDestination(path, {})).toMatchObject({ area });
  });
  it("opens the real importer from an existing upload link", () => {
    expect(redesignedDestination("/app/crm/calls", { upload: true })).toEqual({
      area: "calls",
      view: "import",
    });
  });
  it.each([
    ["/app/crm/calls", { callId: "call", runId: "run", turnId: 4 }],
    ["/app/crm/calls", { view: "status" }],
    ["/app/crm/calls", { view: "playbooks" }],
    ["/app/crm/calls", { sourceError: "Invalid source position." }],
    ["/app/reports", { report: "saved-report" }],
    ["/app/reports", { focus: "legacy-report" }],
    ["/app/reports", { period: "weekly" }],
    ["/app/coaching", { assignment: "existing-assignment" }],
    ["/app/coaching", { view: "progress" }],
    ["/app/settings", { tab: "security" }],
    ["/app/integrations", { code: "oauth-callback" }],
    ["/app/manager", {}],
  ])(
    "preserves %s detail, callback, or access checks inside the redesigned shell",
    (path, search) => {
      expect(redesignedDestination(path, search)).toBeNull();
    },
  );
  it("preserves rep scope and search when opening the redesigned library", () => {
    expect(redesignedDestination("/app/crm/calls", { repId: "rep", q: "customer" })).toMatchObject({
      area: "calls",
      repId: "rep",
      q: "customer",
    });
  });
});

it.each([
  ["/app/coaching", "development"],
  ["/app/coaching/", "development"],
  ["/app/reports", "reports"],
  ["/app/crm/calls", "call"],
  ["/app/settings", "admin"],
])("uses the correct workspace for retained %s detail links", (path, area) => {
  expect(retainedArea(path)).toBe(area);
});
