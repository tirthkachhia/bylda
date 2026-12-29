import { act, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveDevelopment } from "./LiveDevelopment";
import { WorkspaceContext } from "../context";
import { ActionOutcomeError } from "@/lib/bylda-v2/action-error";
import { emptyWorkspace, type FrontendService } from "@/lib/bylda-v2/types";

const actions = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  check: vi.fn(),
  evidence: vi.fn(),
  open: vi.fn(),
}));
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
  loadFocusEvidence: actions.evidence,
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
function Coaching({ manager, focus }: { manager: boolean; focus?: string }) {
  const [view, setView] = useState(focus ? "focus" : "create:clarification");
  return (
    <WorkspaceContext.Provider
      value={{
        data: emptyWorkspace(),
        role: manager ? "manager" : "representative",
        personalId: "rep",
        location: {
          area: "development",
          view,
          id: focus ?? (view === "create:clarification" ? "rep" : undefined),
        },
        go: (area, next, id, filters) =>
          area === "call" ? actions.open(area, next, id, filters) : setView(next!),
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
  const b = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;
  expect(b.disabled).toBe(false);
  await act(async () => b.click());
}
it("loads only the requested focus, opens the cited turn and hides stale evidence on refresh", async () => {
  const objective = {
    id: "chosen",
    title: "Selected",
    version: 2,
    scope: "personal_projection",
    definitionId: "rule",
    behavior: "clarification",
    status: "assigned",
    participantIds: ["rep"],
    activeWindowEnd: "2026-12-31",
    targetEligible: 15,
    history: [],
    followUp: null,
    baseline: {
      ...baseline,
      eligible: 1,
      calls: 1,
      definitionId: "rule",
      period: { start: "2026-10-01", end: "2026-11-01" },
    },
  };
  const rows = [{ ...objective, id: "other", title: "Other" }, objective];
  client.setQueryData(["v2-objectives", "org"], { pages: [rows], pageParams: [0] });
  actions.load.mockResolvedValue(rows);
  const data = {
    ...objective,
    definition: "Check meaning",
    windows: {
      baseline: {
        state: "current",
        outcomeCalls: 0,
        timeline: [true],
        pending: 0,
        examples: [
          {
            id: "event",
            repId: "rep",
            callId: "call-id",
            runId: "run-id",
            anchor: 0,
            at: "2026-10-12",
            observed: true,
            evidence: {
              context: [],
              buyer: [{ turn_id: 0, speaker: "customer", text: "Too expensive" }],
              rep: [{ turn_id: 1, speaker: "rep", text: "Which cost?" }],
            },
          },
        ],
      },
    },
  };
  actions.evidence.mockResolvedValueOnce(data).mockResolvedValue({ ...data, version: 3 });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Coaching manager={false} focus="chosen" />
      </QueryClientProvider>,
    ),
  );
  const waitForText = (text: string) =>
    vi.waitFor(async () => {
      await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 5)));
      expect(host.textContent).toContain(text);
    });
  await waitForText("Too expensive");
  expect(actions.evidence).toHaveBeenCalledOnce();
  expect(actions.evidence).toHaveBeenCalledWith("org", "chosen", expect.anything());
  await click("Open original exchange");
  expect(actions.open).toHaveBeenCalledWith("call", "canonical:run-id:0", "call-id", {
    behavior: "clarification",
  });
  await click("Refresh");
  await waitForText("The sample has changed");
  expect(host.textContent).not.toContain("Too expensive");
});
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
    expect(host.textContent).toContain("No coaching focus yet");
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
    expect(
      host.querySelector(manager ? "tbody" : ".b2-objective-detail h2")?.textContent,
    ).toContain("Committed focus");
    await render("second");
    actions.load.mockResolvedValueOnce([{ ...saved, id: "other", title: "Second focus" }, saved]);
    await submit();
    expect(actions.save.mock.calls[1][4]).not.toBe(key);
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(host.querySelector("tbody")?.textContent).toContain("Second focus");
  },
);
it("discovers a new manager assignment while the rep keeps an empty focus page open", async () => {
  vi.useFakeTimers();
  try {
    actions.load.mockResolvedValue([
      {
        id: "fresh",
        title: "Check the adoption concern",
        status: "assigned",
        version: 1,
        participantIds: ["rep"],
        scope: "personal_projection",
        history: [],
        baseline,
        targetEligible: 15,
        behavior: "clarification",
      },
    ]);
    actions.evidence.mockResolvedValue(null);
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <Coaching manager={false} focus="fresh" />
        </QueryClientProvider>,
      ),
    );
    expect(host.textContent).toContain("No coaching focus yet");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60020);
    });
    expect(host.textContent).toContain("Check the adoption concern");
    expect(actions.load).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
