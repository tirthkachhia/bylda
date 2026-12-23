import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  create: vi.fn(),
  invalidate: vi.fn(),
  created: vi.fn(),
  allowed: true,
  update: vi.fn(),
  roster: [] as { id: string; name: string; status: string }[],
}));
vi.mock("@/lib/queries", () => ({
  createRep: state.create,
  setAgentStatus: state.update,
  repsQuery: () => ({ queryKey: ["reps"] }),
  teamsQuery: () => ({ queryKey: ["teams"] }),
  playbooksQuery: () => ({ queryKey: ["books"] }),
  organizationMembersQuery: () => ({ queryKey: ["members"] }),
  coachingManagerPermissionQuery: () => ({ queryKey: ["permission"] }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate }),
  useQuery: (q: { queryKey: string[] }) => ({
    data:
      q.queryKey[0] === "permission" ? state.allowed : q.queryKey[0] === "reps" ? state.roster : [],
    isPending: false,
    error: null,
  }),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ currentOrgId: "org", user: { id: "owner" } }) }));
vi.mock("@/lib/workspace-view", () => ({ useWorkspaceView: () => "agent" }));
vi.mock("@tanstack/react-router", () => ({ Link: () => null }));
vi.mock("@/lib/coaching/workspace", () => ({
  teamsQuery: () => ({ queryKey: ["teams"] }),
  saveTeam: vi.fn(),
}));
vi.mock("./ManagerAgents", () => ({ ManagerAgents: () => <p>Invite sign-in access</p> }));
import { AddRepresentative } from "./AddRepresentative";
import { WorkspaceTeams } from "./WorkspaceTeams";

Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
beforeEach(() => {
  vi.clearAllMocks();
  state.allowed = true;
  state.roster = [];
  state.create.mockResolvedValue({ id: "new-rep", name: "Sam" });
});
afterEach(() => {
  act(() => root.unmount());
  root = createRoot(host);
});
function start(name = "  Sam  ") {
  act(() =>
    root.render(
      <AddRepresentative organizationId="org" userId="owner" onCreated={state.created} />,
    ),
  );
  act(() => host.querySelector("button")!.click());
  act(() => {
    const input = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, name);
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
it("creates a named recording profile without requiring a team, email or login invitation", async () => {
  start();
  await submit();
  expect(state.create).toHaveBeenCalledWith("org", "owner", "Sam");
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ["reps", "org"] });
  expect(state.created).toHaveBeenCalledWith({ id: "new-rep", name: "Sam" });
  expect(host.querySelector("form")).toBeNull();
});
it("keeps input and allows retry after a failed save", async () => {
  state.create.mockRejectedValueOnce(new Error("Workspace permission denied"));
  start();
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "Workspace permission denied",
  );
  expect(host.querySelector("input")?.value).toBe("  Sam  ");
  expect(state.created).not.toHaveBeenCalled();
  await submit();
  expect(state.created).toHaveBeenCalledOnce();
});
it("prevents duplicate submissions while the save is pending", async () => {
  let finish!: (value: unknown) => void;
  state.create.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  start();
  await submit();
  await submit();
  expect(state.create).toHaveBeenCalledOnce();
  await act(async () => finish({ id: "new-rep", name: "Sam" }));
});
it("shows setup to a server-authorized owner even with the agent display preference", () => {
  act(() => root.render(<WorkspaceTeams />));
  expect(host.textContent).toContain("Add representative");
  expect(host.textContent).toContain("Invite sign-in access");
});
it("hides rep creation and invitations when server manager permission is denied", () => {
  state.allowed = false;
  act(() => root.render(<WorkspaceTeams />));
  expect(host.textContent).not.toContain("Add representative");
  expect(host.textContent).not.toContain("Invite sign-in access");
});

it("opens a dialog form immediately and cancels without creating a profile", () => {
  const cancel = vi.fn();
  act(() =>
    root.render(<AddRepresentative organizationId="org" userId="owner" onCancel={cancel} />),
  );
  expect(document.activeElement).toBe(host.querySelector("input"));
  act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!.click());
  expect(cancel).toHaveBeenCalledOnce();
  expect(state.create).not.toHaveBeenCalled();
});
it("supports repeated saves without leaving the form or submitting an empty name", async () => {
  start();
  await act(async () => host.querySelector<HTMLButtonElement>('button[value="another"]')!.click());
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Sam added");
  expect(host.querySelector("input")?.value).toBe("");
  expect(document.activeElement).toBe(host.querySelector("input"));
  expect(state.created).not.toHaveBeenCalled();
  await submit();
  expect(state.create).toHaveBeenCalledOnce();
  act(() => {
    const field = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Lee");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  state.create.mockResolvedValueOnce({ id: "lee", name: "Lee" });
  await submit();
  expect(state.created).toHaveBeenCalledWith({ id: "lee", name: "Lee" });
  expect(state.invalidate).toHaveBeenCalledTimes(2);
});

it("confirms removal by name, supports cancel, and refreshes the full roster", async () => {
  const rep = { id: "one", name: "Sam", status: "active" };
  state.roster = [rep];
  act(() => root.render(<WorkspaceTeams />));
  const remove = host.querySelector<HTMLButtonElement>('[aria-label="Remove agent · Sam"]')!;
  act(() => remove.click());
  const dialog = () => document.querySelector('[role="alertdialog"]');
  expect(dialog()?.textContent).toContain("Remove Sam?");
  expect(dialog()?.textContent).toContain("Past calls and reports stay saved");
  act(() => dialog()!.querySelector<HTMLButtonElement>("button")!.click());
  expect(state.update).not.toHaveBeenCalled();
  expect(dialog()).toBeNull();
  act(() => remove.click());
  await act(async () => dialog()!.querySelector<HTMLButtonElement>(".agent-remove")!.click());
  expect(state.update).toHaveBeenCalledWith("org", rep, "archived");
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ["reps", "org"] });
  expect(dialog()).toBeNull();
});
it("keeps removed agents out of active rows and allows retrying a failed restore", async () => {
  const rep = { id: "one", name: "Sam", status: "archived" };
  state.roster = [rep];
  act(() => root.render(<WorkspaceTeams />));
  expect(host.textContent).toContain("0 active representatives");
  expect(host.querySelector(".agent-remove")).toBeNull();
  act(() => host.querySelector<HTMLButtonElement>("details button")!.click());
  state.update.mockRejectedValueOnce(new Error("Refresh and retry"));
  const confirm = () =>
    document.querySelector<HTMLButtonElement>('[role="alertdialog"] .b2-primary')!;
  await act(async () => confirm().click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Refresh and retry");
  expect(state.invalidate).not.toHaveBeenCalled();
  await act(async () => confirm().click());
  expect(state.update).toHaveBeenCalledWith("org", rep, "active");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
});
