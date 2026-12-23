import { act, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveDevelopment } from "./LiveDevelopment";
import { WorkspaceContext } from "../context";
import { ActionOutcomeError } from "@/lib/bylda-v2/action-error";
import { emptyWorkspace, type FrontendService } from "@/lib/bylda-v2/types";

const actions = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn(), check: vi.fn() }));
const baseline = { observed: 1, eligible: 3, calls: 3, eventIds: ["event"] };
vi.mock("@/lib/bylda-v2/development-service", () => ({
  behaviorDefinitionsQuery: () => ({
    queryKey: ["definitions"],
    queryFn: async () => [],
    initialData: [
      {
        id: "d",
        source_family: "canonical",
        behavior_key: "clarification",
        label: "Clarification",
      },
    ],
  }),
  previewObjective: async () => baseline,
  loadObjectives: actions.load,
  saveLiveObjective: actions.save,
  checkCoachingWrite: actions.check,
}));
vi.mock("@/lib/queries", () => ({
  repsQuery: () => ({
    queryKey: ["reps"],
    queryFn: async () => [],
    initialData: [{ name: "Test", id: "rep" }],
  }),
}));
vi.mock("@/components/app/coaching/CoachingAssignments", () => ({
  CoachingAssignments: () => null,
}));
vi.mock("../primitives", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../primitives")>()),
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <section role="dialog">{children}</section> : null,
}));
function Coaching({ manager }: { manager: boolean }) {
  const [view, setView] = useState("create:clarification");
  return (
    <WorkspaceContext.Provider
      value={{
        data: emptyWorkspace(),
        role: manager ? "manager" : "representative",
        personalId: "rep",
        location: { area: "development", view, id: "rep" },
        go: (_, next) => setView(next!),
        notify: vi.fn(),
        reload: vi.fn(),
        setData: vi.fn(),
        callView: { current: null },
        service: {
          mode: "live",
          context: {
            organizationId: "org",
            manager,
            userId: "actor",
            representativeId: manager ? null : "rep",
          },
        } as FrontendService,
      }}
    >
      <LiveDevelopment key={view} />
    </WorkspaceContext.Provider>
  );
}
let host: HTMLDivElement, root: ReturnType<typeof createRoot>, client: QueryClient;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  host = document.createElement("div");
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 15000, retry: false } } });
  client.setQueryData(["v2-objectives", "org"], { pages: [[]], pageParams: [0] });
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  vi.unstubAllGlobals();
});
async function click(text: string) {
  const b = [...host.querySelectorAll("button")].find((b) => b.textContent === text)!;
  expect(b.disabled).toBe(false);
  await act(async () => b.click());
}
it.each([true, false])(
  "refreshes a committed focus before switching views after recovery or normal save for manager=%s",
  async (manager) => {
    const status = manager ? "assigned" : "draft";
    const saved = {
      id: "focus",
      title: "Committed focus",
      status,
      participantIds: ["rep"],
      history: [],
      baseline,
      targetEligible: 15,
    };
    let release!: () => void;
    actions.load.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve([saved]);
        }),
    );
    actions.save
      .mockRejectedValueOnce(new ActionOutcomeError("uncertain", "Interrupted"))
      .mockResolvedValueOnce(saved);
    actions.check.mockResolvedValue({ status: "success", result: saved });
    const render = (key: string) =>
      act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <Coaching key={key} manager={manager} />
          </QueryClientProvider>,
        ),
      );
    await render("first");
    expect(host.textContent).toContain("Start a coaching plan");
    async function submit() {
      await click("Review baseline");
      act(() =>
        [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].at(-1)!.click(),
      );
      await click(manager ? "Confirm assignment" : "Save personal draft for manager review");
    }
    await submit();
    const key = actions.save.mock.calls[0][4];
    expect(actions.save.mock.calls[0][3]).toMatchObject({ status, participantIds: ["rep"] });
    expect(host.querySelector("fieldset")?.disabled).toBe(true);
    await click("Check original action status");
    expect(actions.check).toHaveBeenCalledWith("org", key);
    expect(actions.save).toHaveBeenCalledOnce();
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => release());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector("tbody")?.textContent).toContain("Committed focus");
    await render("second");
    actions.load.mockResolvedValueOnce([{ ...saved, id: "other", title: "Second focus" }, saved]);
    await submit();
    expect(actions.save.mock.calls[1][4]).not.toBe(key);
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(host.querySelector("tbody")?.textContent).toContain("Second focus");
  },
);
