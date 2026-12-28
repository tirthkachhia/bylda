import { describe, expect, it, vi } from "vitest";
const read = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: read } }));
import { chooseLoginWorkspace, configureLoginWorkspace } from "../manager-access";
const memberships = [
  { organization_id: "personal", role: "owner" },
  { organization_id: "work", role: "manager" },
  { organization_id: "agent", role: "member" },
];
describe("login workspace selection", () => {
  it("finds a manager's invited workspace ahead of a provisioned personal account", () => {
    expect(chooseLoginWorkspace(memberships, true, null)?.organization_id).toBe("work");
  });
  it("rejects agent-only manager access and ignores a saved unauthorized workspace", () => {
    expect(chooseLoginWorkspace([memberships[2]], true, "agent")).toBeUndefined();
    expect(chooseLoginWorkspace(memberships, true, "agent")?.organization_id).toBe("work");
    expect(chooseLoginWorkspace(memberships, true, "forged")?.organization_id).toBe("work");
  });
  it("opens an agent's linked workspace ahead of a provisioned personal account", () => {
    expect(chooseLoginWorkspace(memberships, false, null, ["agent"])?.organization_id).toBe(
      "agent",
    );
  });
  it("preserves a verified workspace selection", () => {
    expect(chooseLoginWorkspace(memberships, true, "personal")?.organization_id).toBe("personal");
  });
});

it.each([
  ["agent", ["agent"], undefined, "agent"],
  ["agent", ["agent"], true, "work"],
  ["agent", [], undefined, "work"],
  ["forged", ["agent"], undefined, "work"],
  ["other-admin", ["agent"], undefined, "other-admin"],
] as const)(
  "rechecks the selected team on sign-in (%s, %j, %s)",
  async (preferred, linked, manager, expected) => {
    const membershipsForUser = [...memberships, { organization_id: "other-admin", role: "admin" }];
    read.mockImplementation((table: string) => ({
      select: () => ({
        eq: () =>
          table === "reps"
            ? { data: linked.map((organization_id) => ({ organization_id })) }
            : { order: () => ({ data: membershipsForUser }) },
      }),
    }));
    sessionStorage.setItem("bylda-workspace:preferred-user", preferred);
    try {
      expect((await configureLoginWorkspace("preferred-user", manager))?.organization_id).toBe(
        expected,
      );
    } finally {
      sessionStorage.removeItem("bylda-workspace:preferred-user");
    }
  },
);
