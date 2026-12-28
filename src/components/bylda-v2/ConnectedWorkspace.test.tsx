import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  access: {
    pending: false,
    error: null as Error | null,
    manager: false,
    rep: null as { id: string } | null,
    retry: vi.fn(),
  },
  signOut: vi.fn(),
  switchWorkspace: vi.fn(),
  accept: vi.fn(),
  workspaces: [{ organization_id: "other", organizations: { name: "Other workspace" } }],
  invites: [] as { id: string; workspaceName?: string; role: string; expires_at: string }[],
  pending: vi.fn(),
  clear: vi.fn(),
  navigate: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    currentOrgId: "org",
    user: { id: "user" },
    signOut: state.signOut,
    switchWorkspace: state.switchWorkspace,
  }),
}));
vi.mock("@/lib/coaching/workspace-access", () => ({
  useCoachingWorkspaceAccess: () => state.access,
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => state.navigate }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/coaching/invitations", () => ({
  pendingInvitationsQuery: (user: string) => {
    state.pending(user);
    return { queryKey: ["coaching-invitations", user] };
  },
  acceptCoachingInvitation: state.accept,
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ clear: state.clear }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === "workspace-memberships" ? state.workspaces : state.invites,
    isPending: false,
    error: null,
    refetch: vi.fn(),
  }),
}));
vi.mock("sonner", () => ({ toast: { error: state.toast } }));
vi.mock("@/lib/bylda-v2/live-service", () => ({ createLiveService: () => ({ mode: "live" }) }));
vi.mock("./ByldaWorkspace", () => ({
  ByldaWorkspace: ({
    children,
    onSignOut,
  }: {
    children?: ReactNode;
    onSignOut: () => Promise<void>;
  }) => (
    <div data-redesign>
      {children ?? "Workspace"}
      <button onClick={() => void onSignOut()}>Sign out</button>
    </div>
  ),
}));
import { ConnectedWorkspace } from "./ConnectedWorkspace";

Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
beforeEach(() => {
  vi.clearAllMocks();
  state.access = { pending: false, error: null, manager: false, rep: null, retry: vi.fn() };
  state.signOut.mockResolvedValue(undefined);
  state.invites = [];
  state.switchWorkspace.mockReset().mockResolvedValue(undefined);
  state.accept.mockReset().mockResolvedValue("invited-org");
});
afterEach(() => {
  act(() => root.unmount());
  root = createRoot(host);
});

it("keeps workspace content unavailable until membership resolves", () => {
  state.access.pending = true;
  act(() => root.render(<ConnectedWorkspace location={{ area: "home" }} />));
  expect(host.textContent).toContain("Checking workspace access");
  expect(host.querySelector("[data-redesign]")).toBeNull();
  state.access.pending = false;
  act(() => root.render(<ConnectedWorkspace location={{ area: "home" }} />));
  expect(host.textContent).toContain("Ask your manager for an invite");
});
it("retains account recovery screens for signed-in users without a rep assignment", () => {
  act(() =>
    root.render(
      <ConnectedWorkspace location={{ area: "admin" }}>
        <div>Account settings</div>
      </ConnectedWorkspace>,
    ),
  );
  expect(host.querySelector("[data-redesign]")?.textContent).toContain("Account settings");
});
it("clears cached workspace data only after successful sign-out", async () => {
  state.access.manager = true;
  act(() => root.render(<ConnectedWorkspace location={{ area: "home" }} />));
  await act(async () => host.querySelector("button")!.click());
  expect(state.signOut).toHaveBeenCalledOnce();
  expect(state.clear).toHaveBeenCalledOnce();
  expect(state.navigate).toHaveBeenCalledWith({ to: "/auth/sign-in", replace: true });
});
it("retains the session and reports a failed sign-out", async () => {
  state.access.manager = true;
  state.signOut.mockRejectedValue(new Error("Connection unavailable"));
  act(() => root.render(<ConnectedWorkspace location={{ area: "home" }} />));
  await act(async () => host.querySelector("button")!.click());
  expect(state.clear).not.toHaveBeenCalled();
  expect(state.navigate).not.toHaveBeenCalled();
  expect(state.toast).toHaveBeenCalledWith("Connection unavailable");
});

function button(label: string) {
  const b = [...host.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!b) throw new Error("Missing " + label);
  return b;
}
const pending = {
  id: "invite",
  role: "member",
  workspaceName: "Invited team",
  expires_at: "2099-01-01T00:00:00Z",
};
it("lets a signed-in unlinked user select their only other membership without mounting the workspace", async () => {
  act(() => root.render(<ConnectedWorkspace location={{ area: "home" }} />));
  const picker = host.querySelector<HTMLSelectElement>("#workspace-picker")!;
  expect(picker.selectedOptions[0].textContent).toBe("Choose a workspace");
  expect(state.switchWorkspace).not.toHaveBeenCalled();
  await act(async () => {
    picker.value = "other";
    picker.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(state.switchWorkspace).toHaveBeenCalledWith("other");
  expect(state.clear).toHaveBeenCalledOnce();
  expect(state.navigate).toHaveBeenCalledWith({ to: "/app" });
  expect(host.querySelector("[data-redesign]")).toBeNull();
});
it("allows sign out from a denied workspace", async () => {
  act(() => root.render(<ConnectedWorkspace location={{ area: "home" }} />));
  await act(async () => button("Sign out").click());
  expect(state.signOut).toHaveBeenCalledOnce();
  expect(state.clear).toHaveBeenCalledOnce();
  expect(state.navigate).toHaveBeenCalledWith({ to: "/auth/sign-in", replace: true });
});
it("does not accept or switch on expired, unverified or malformed invites", () => {
  state.invites = [
    { ...pending, expires_at: "2001-01-01" },
    { ...pending, id: "other", workspaceName: undefined },
    { ...pending, id: "invalid", expires_at: "invalid" },
  ];
  act(() => root.render(<ConnectedWorkspace location={{ area: "calls" }} />));
  expect(state.pending).toHaveBeenCalledWith("user");
  expect(host.textContent).toContain("expired");
  expect(host.textContent).toContain("Workspace unavailable");
  expect(host.textContent).not.toContain("Accept and open");
  expect(state.accept).not.toHaveBeenCalled();
  expect(state.switchWorkspace).not.toHaveBeenCalled();
});
it("offers membership retry without a second acceptance if the switch fails", async () => {
  state.invites = [pending];
  state.switchWorkspace.mockRejectedValue(new Error("Check membership"));
  act(() => root.render(<ConnectedWorkspace location={{ area: "home" }} />));
  expect(state.accept).not.toHaveBeenCalled();
  await act(async () => button("Accept and open inviting workspace").click());
  expect(state.accept).toHaveBeenCalledWith("invite");
  expect(state.switchWorkspace).toHaveBeenCalledWith("invited-org");
  expect(host.textContent).toContain("Invitation accepted");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Check membership");
  await act(async () => button("Open workspace").click());
  expect(state.switchWorkspace).toHaveBeenCalledTimes(2);
  expect(state.accept).toHaveBeenCalledOnce();
  expect(host.querySelector("[data-redesign]")).toBeNull();
  expect(state.navigate).not.toHaveBeenCalled();
});
it("stays outside the workspace when an invite is revoked during acceptance", async () => {
  state.invites = [pending];
  state.accept.mockRejectedValue(new Error("Invitation revoked"));
  act(() => root.render(<ConnectedWorkspace location={{ area: "home" }} />));
  await act(async () => button("Accept and open inviting workspace").click());
  expect(host.textContent).toContain("Invitation revoked");
  expect(state.switchWorkspace).not.toHaveBeenCalled();
  expect(host.querySelector("[data-redesign]")).toBeNull();
});
