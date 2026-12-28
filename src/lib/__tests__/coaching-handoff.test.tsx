import { act, createContext, useContext } from "react";
import { createRoot } from "react-dom/client";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CallNotes } from "@/components/app/coaching/CallNotes";
import { CoachingAssignments } from "@/components/app/coaching/CoachingAssignments";

const Role = createContext("rep");
const notes: {
  author_id: string;
  body: string;
  id: string;
  created_at: string;
  updated_at: string;
}[] = [];
const assignment = {
  id: "focus",
  rep_id: "rep",
  organization_id: "org",
  status: "active",
  focus: "Clarify concerns",
  note: "Explore adoption risk",
  check_in_note: "",
  updated_at: "v1",
};
const reads = vi.fn();
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ currentOrgId: "org", user: { id: useContext(Role) } }),
}));
vi.mock("@/lib/coaching/workspace-access", () => ({
  useCoachingWorkspaceAccess: () => ({
    manager: useContext(Role) === "manager",
    rep: { id: "rep" },
  }),
}));
vi.mock("@/lib/queries", () => ({
  repsQuery: () => ({ queryKey: ["reps"], queryFn: async () => [{ id: "rep", name: "Test rep" }] }),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn(), Link: () => null }));
vi.mock("@/components/app/coaching/AssignmentDelivery", () => ({ AssignmentDelivery: () => null }));
vi.mock("@/components/app/coaching/BehaviorManagerBrief", () => ({
  BehaviorManagerBrief: () => null,
}));
vi.mock("@/lib/coaching/collaboration", () => ({
  callNotesQuery: (org: string, id: string) => ({
    queryKey: ["call-notes", org, id],
    queryFn: async () => {
      reads();
      return [...notes];
    },
  }),
  saveCallNote: async (_org: string, _id: string, body: string) => {
    notes.push({
      id: "note",
      body,
      author_id: "manager",
      created_at: "2026-12-01",
      updated_at: "2026-12-01",
    });
  },
  coachingAssignmentsQuery: (org: string) => ({
    queryKey: ["coaching-assignments", org],
    queryFn: async () => [{ ...assignment }],
  }),
  updateCoachingAssignment: async (_row: unknown, patch: object) =>
    Object.assign(assignment, patch, { updated_at: "v2" }),
}));

const sessions = ["rep", "manager"].map((role) => ({ role, host: document.createElement("div") }));
const dispose: (() => void)[] = [];
function mount(view: "notes" | "assignments") {
  for (const { role, host } of sessions) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 30000 } },
    });
    const root = createRoot(host);
    act(() =>
      root.render(
        <Role.Provider value={role}>
          <QueryClientProvider client={client}>
            {view === "notes" ? (
              <CallNotes callId="qa" />
            ) : (
              <CoachingAssignments assignmentId="focus" />
            )}
          </QueryClientProvider>
        </Role.Provider>,
      ),
    );
    dispose.push(() => {
      act(() => root.unmount());
      client.clear();
    });
  }
}
const [rep, manager] = sessions.map((s) => s.host);
const tick = async (ms = 10) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
function type(host: HTMLDivElement, value: string) {
  const field = host.querySelector("textarea")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
      field,
      value,
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function click(host: HTMLDivElement, text: string) {
  const button = [...host.querySelectorAll("button")].find((b) => b.textContent === text)!;
  await act(async () => button.click());
  await tick();
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notes.length = 0;
  reads.mockClear();
  focusManager.setFocused(true);
});
afterEach(() => {
  dispose.splice(0).forEach((f) => f());
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("refreshes another session's note without resetting the rep draft or polling a hidden view", async () => {
  mount("notes");
  await tick();
  type(rep, "My unfinished response");
  type(manager, "Check which team is piloting.");
  await click(manager, "Save note");
  expect(manager.textContent).toContain("Check which team is piloting.");
  expect(rep.textContent).not.toContain("Check which team is piloting.");
  await tick(60010);
  expect(rep.textContent).toContain("Check which team is piloting.");
  expect(rep.querySelector("textarea")?.value).toBe("My unfinished response");
  expect(rep.textContent).not.toContain("Edit note");
  focusManager.setFocused(false);
  reads.mockClear();
  await tick(120000);
  expect(reads).not.toHaveBeenCalled();
});
it("keeps the rep on Check-in and shows a manager's edit without navigating", async () => {
  mount("assignments");
  await tick();
  await click(rep, "Check-in");
  await click(manager, "Check-in");
  type(manager, "Review the pilot on Tuesday.");
  await click(manager, "Save check-in");
  expect(assignment.check_in_note).toBe("Review the pilot on Tuesday.");
  expect(rep.textContent).toContain("No manager check-in");
  await tick(60010);
  expect(rep.textContent).toContain("Review the pilot on Tuesday.");
  expect(rep.querySelector("textarea")).toBeNull();
});
