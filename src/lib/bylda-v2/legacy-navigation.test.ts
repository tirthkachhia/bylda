import { describe, expect, it } from "vitest";
import { redesignedDestination } from "./legacy-navigation";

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
    ["/app/crm/calls", { repId: "rep" }],
    ["/app/crm/calls", { q: "customer" }],
    ["/app/crm/calls", { view: "status" }],
    ["/app/reports", { report: "saved-report" }],
    ["/app/reports", { focus: "legacy-report" }],
    ["/app/coaching", { assignment: "existing-assignment" }],
    ["/app/settings", { tab: "security" }],
    ["/app/integrations", { code: "oauth-callback" }],
    ["/app/manager", {}],
  ])(
    "preserves %s detail, callback, or access checks inside the redesigned shell",
    (path, search) => {
      expect(redesignedDestination(path, search)).toBeNull();
    },
  );
});
