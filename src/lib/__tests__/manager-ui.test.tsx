import { act, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  view: "manager" as "manager" | "agent",
  permission: { data: true, isPending: false, isError: false },
  invite: vi.fn(),
  save: vi.fn(),
  invalidate: vi.fn(),
  toast: vi.fn(),
  signIn: vi.fn(),
  configure: vi.fn(),
  brief: vi.fn(),
}));
vi.mock("@/lib/workspace-view", () => ({ useWorkspaceView: () => state.view }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useRouterState: () => undefined,
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  Navigate: ({ to }: { to: string }) => <a href={to}>Open redesigned workspace</a>,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => state.permission,
  useQueryClient: () => ({ invalidateQueries: state.invalidate, setQueryData: vi.fn() }),
}));
vi.mock("@/lib/coaching/workspace", () => ({ saveTeam: state.save }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ currentOrgId: "org", user: { id: "manager" } }),
}));
vi.mock("@/lib/queries", () => ({ coachingManagerPermissionQuery: vi.fn() }));
vi.mock("@/components/app/ManagerIntelligenceFeed", () => ({
  ManagerIntelligenceFeed: () => {
    state.brief();
    return <div>Intelligence</div>;
  },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signInWithPassword: state.signIn } },
}));
vi.mock("@/lib/manager-access", () => ({ configureLoginWorkspace: state.configure }));
vi.mock("@/lib/invokeEdge", () => ({ invokeEdge: state.invite }));
vi.mock("sonner", () => ({ toast: { success: state.toast, error: state.toast } }));
import { ManagerAgents } from "@/components/app/coaching/ManagerAgents";
import { SignIn } from "@/routes/auth.sign-in";
import { Route } from "@/routes/app.manager";
const ManagerHome = Route.options.component as ComponentType;
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
beforeEach(() => {
  vi.clearAllMocks();
  state.view = "manager";
  state.permission = { data: true, isPending: false, isError: false };
  state.invite.mockResolvedValue({ status: "invited" });
});
afterEach(() => {
  act(() => root.unmount());
  root = createRoot(host);
});
function fill(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}
const teams = [
  {
    id: "team",
    organization_id: "org",
    name: "Sales",
    manager_id: "manager",
    rep_ids: [],
    playbook_id: null,
    updated_at: "now",
  },
];
it("creates the first team once, retaining it on failed delivery and retry", async () => {
  state.save.mockResolvedValue(teams[0]);
  state.invite.mockRejectedValueOnce(new Error("Delivery failed"));
  act(() => root.render(<ManagerAgents managerId="manager" organizationId="org" teams={[]} />));
  fill(host.querySelector("input")!, "jane.agent+demo@example.com");
  expect(host.querySelectorAll("input")[1].value).toBe("Jane Agent");
  await submit();
  expect(state.save).toHaveBeenCalledWith("org", {
    name: "Sales team",
    manager_id: "manager",
    rep_ids: [],
    playbook_id: null,
  });
  expect(state.invite).toHaveBeenCalledWith(
    "team-invite",
    expect.objectContaining({ teamId: "team", role: "member", name: "Jane Agent" }),
    { retries: 0 },
  );
  expect(host.textContent).toContain("Delivery failed");
  await submit();
  expect(state.save).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("Invite sent to jane.agent+demo@example.com");
});
it("requires an explicit choice for multiple teams and explains in-app acceptance", async () => {
  state.invite.mockResolvedValueOnce({ status: "invited", email_status: "added_existing" });
  act(() =>
    root.render(
      <ManagerAgents
        managerId="manager"
        organizationId="org"
        teams={[...teams, { ...teams[0], id: "other", name: "Other" }]}
      />,
    ),
  );
  fill(host.querySelector("input")!, "alex@example.com");
  await submit();
  expect(state.invite).not.toHaveBeenCalled();
  act(() => host.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click());
  await submit();
  expect(state.invite).toHaveBeenCalledWith(
    "team-invite",
    expect.objectContaining({ teamId: "other" }),
    { retries: 0 },
  );
  expect(host.textContent).toContain("Workspace invitations");
});
it("does not provision a team on malformed email or invite after failed team creation", async () => {
  state.save.mockRejectedValueOnce({ code: "23505" });
  act(() => root.render(<ManagerAgents managerId="manager" organizationId="org" teams={[]} />));
  fill(host.querySelector("input")!, "jane@example");
  await submit();
  expect(state.save).not.toHaveBeenCalled();
  fill(host.querySelector("input")!, "jane@example.com");
  await submit();
  expect(state.invite).not.toHaveBeenCalled();
  expect(host.textContent).toContain("team name is taken");
});
it("adds an agent to the selected team and refreshes the team and rep views", async () => {
  act(() => root.render(<ManagerAgents managerId="manager" organizationId="org" teams={teams} />));
  fill(host.querySelectorAll("input")[0], "jane@example.com");
  fill(host.querySelectorAll("input")[1], "Jane Agent");
  await submit();
  expect(state.invite).toHaveBeenCalledWith(
    "team-invite",
    {
      organizationId: "org",
      teamId: "team",
      name: "Jane Agent",
      email: "jane@example.com",
      role: "member",
    },
    { retries: 0 },
  );
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ["reps", "org"] });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ["coaching-teams", "org"] });
  expect(host.querySelectorAll("input")[0].value).toBe("");
});
it("preserves input and reports a failed agent invitation", async () => {
  state.invite.mockRejectedValue(new Error("Agent belongs to another manager"));
  act(() => root.render(<ManagerAgents managerId="manager" organizationId="org" teams={teams} />));
  fill(host.querySelectorAll("input")[0], "jane@example.com");
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("another manager");
  expect(host.querySelector('input[type="email"]')?.getAttribute("value")).toBe("jane@example.com");
  expect(state.invalidate).not.toHaveBeenCalled();
});
it("does not render manager data while access is pending or denied", () => {
  state.permission = { data: false, isPending: true, isError: false };
  act(() => root.render(<ManagerHome />));
  expect(host.textContent).toContain("Checking manager access");
  expect(state.brief).not.toHaveBeenCalled();
  state.permission = { data: false, isPending: false, isError: false };
  act(() => root.render(<ManagerHome />));
  expect(host.textContent).toContain("Manager access required");
  expect(state.brief).not.toHaveBeenCalled();
});
it("opens the redesigned workspace for verified managers", () => {
  act(() => root.render(<ManagerHome />));
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/app/v2");
  expect(state.brief).not.toHaveBeenCalled();
});
it("lands verified managers on Home regardless of the old login form", () => {
  state.view = "agent";
  act(() => root.render(<ManagerHome />));
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/app/v2");
  expect(state.brief).not.toHaveBeenCalled();
});
it("checks the authenticated account's manager membership before redirecting", async () => {
  state.signIn.mockResolvedValue({ data: { user: { id: "agent" } }, error: null });
  state.configure.mockRejectedValue(new Error("This account has no manager access"));
  act(() => root.render(<SignIn />));
  expect(host.querySelector("h1")?.textContent).toBe("Sign in");
  fill(host.querySelector('input[type="email"]')!, "agent@example.com");
  fill(host.querySelector('input[type="password"]')!, "password123");
  await submit();
  expect(state.configure).toHaveBeenCalledWith("agent");
  expect(state.toast).toHaveBeenCalledWith("This account has no manager access");
});

it("can reveal and mask the password without submitting the login", () => {
  act(() => root.render(<SignIn />));
  const input = host.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')!;
  fill(input, "test-only");
  const toggle = host.querySelector<HTMLButtonElement>('button[aria-label="Show password"]')!;
  act(() => toggle.click());
  expect(input.type).toBe("text");
  expect(toggle.getAttribute("aria-label")).toBe("Hide password");
  act(() => toggle.click());
  expect(input.type).toBe("password");
  expect(input.value).toBe("test-only");
  expect(state.signIn).not.toHaveBeenCalled();
});
