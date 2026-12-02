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
  clear: vi.fn(),
  navigate: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ currentOrgId: "org", user: { id: "user" }, signOut: state.signOut }),
}));
vi.mock("@/lib/coaching/workspace-access", () => ({
  useCoachingWorkspaceAccess: () => state.access,
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => state.navigate }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ clear: state.clear }) }));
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
  expect(host.textContent).toContain("not linked to an authorized representative");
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
