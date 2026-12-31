import { act } from "react";
import * as edge from "@/lib/invokeEdge";
import * as queries from "@/lib/queries";
import type { CallViewMemory } from "../context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrontendService } from "@/lib/bylda-v2/types";
import type { CoachingCall } from "@/lib/coaching/calls";
import { emptyWorkspace } from "@/lib/bylda-v2/types";
import { WorkspaceContext, type Destination } from "../context";

const state = vi.hoisted(() => ({
  scopes: [] as unknown[],
  queryOptions: new Map<unknown, unknown>(),
  readPage: vi.fn(async () => ({ calls: [], nextOffset: 20 })),
  refetchQueries: vi.fn(),
  go: vi.fn(),
  refetch: vi.fn(),
  reportCalls: 1,
  withTeam: false,
  savedTeamReport: false,
  prefetch: vi.fn(),
  loadingSales: false,
  needsSetup: false,
  emptyHome: false,
  multiObjection: false,
  hasSchedule: false,
  jobActive: false,
  runId: "canonical-run",
  extraCalls: 0,
  unavailableProfile: "",
}));
vi.mock("@/components/app/coaching/DeliveryChannels", () => ({ DeliveryChannels: () => null }));
vi.mock("@/components/app/coaching/OutcomeImport", () => ({
  OutcomeImport: ({ callIds }: { callIds: string[] }) => <p>Visible IDs {callIds.join(",")}</p>,
}));
const call: CoachingCall = {
  id: "live-call",
  rep_id: "rep",
  lead_id: null,
  contact_id: null,
  provider: null,
  direction: "outbound",
  status: "completed",
  coaching_error: null,
  dealName: null,
  segments: [],
  contactName: "Real source",
  company: "Live company",
  repName: "Sam Live",
  started_at: "2026-12-02T12:00:00Z",
  created_at: "2026-12-02T12:00:00Z",
  duration: 180,
  disposition: "follow_up",
  coaching_stage: "analyzed",
  coaching_updated_at: new Date().toISOString(),
  transcript: "Retained transcript",
  insight: {
    id: "insight",
    summary: "A saved call finding",
    sales_profile: null,
    vertical_insights: null,
  },
  audio_path: null,
  recording_url: null,
};
const measurement = {
  observed: 2,
  eligible: 4,
  calls: 3,
  rateAvailable: false,
  eventIds: ["canonical-event"],
  contextKeys: [],
  period: { start: "2026-11-01", end: "2026-12-01", label: "Stored source sample" },
};
const report = {
  id: "saved-report",
  rep_id: "rep",
  period_start: "2026-11-01",
  period_end: "2026-12-01",
  status: "completed",
  call_count: 4,
  report: { headline: "A saved report headline" },
};
const objective = {
  id: "objective",
  title: "A real objective",
  version: 2,
  status: "observing",
  baseline: measurement,
  followUp: { ...measurement, eligible: 4 },
  targetEligible: 10,
  canManage: true,
  participantIds: ["rep"],
  activeWindowEnd: "2026-12-31",
  history: [],
};
const knowledge = {
  id: "knowledge",
  title: "Reviewed source guidance",
  guidance: "Retained guidance text",
  status: "reviewed",
  version: 1,
  currentVersion: 1,
  visibility: "organization",
  evidenceIds: [],
  limitations: [],
  history: [],
  canEdit: false,
  canReview: false,
};
vi.mock("@/lib/coaching/calls", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coaching/calls")>()),
  loadCoachingCallsPage: state.readPage,
}));
vi.mock("@tanstack/react-query", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-query")>("@tanstack/react-query");
  const query = (opts: { queryKey: readonly unknown[] }) => {
    state.scopes.push(opts.queryKey);
    state.queryOptions.set(opts.queryKey[0], opts);
    const key = opts.queryKey[0];
    let data: unknown = [];
    if (key === "duplicate-recordings")
      data = [
        {
          id: "abcdef",
          counted_id: "kept-123456",
          uploaded_at: "2026-10-01",
          rep_name: "Sam",
          counted_rep: "Alex",
          summary: "A review-only copy.",
        },
      ];
    if (key === "v2-review-outcomes") data = ["follow_up", "placed"];
    if (key === "recorded-outcomes" && (opts.queryKey[3] === call.id || opts.queryKey[3] === null))
      data = [
        {
          id: "saved",
          call_id: call.id,
          outcome: "approved",
          occurred_at: "2026-12-01",
          source_reference: "CSV record",
        },
      ];
    if (key === "report-schedules" && state.hasSchedule)
      data = [
        {
          id: "schedule",
          rep_id: "rep",
          cadence: "weekly",
          days: 7,
          time_zone: "UTC",
          next_run_at: "2026-12-08T10:00:00Z",
          enabled: true,
        },
      ];
    if (state.needsSetup && key === "sales-evidence") {
      data = {
        admin: true,
        rows: [
          { id: call.id, sale: "unlinked", meeting: "unlinked", assigned: true, timed: false },
        ],
      };
    }
    if (state.needsSetup && key === "sales-context" && opts.queryKey[3] === "call-correction") {
      data = { state: "setup", canGenerate: true };
    }
    if (key === "sales-evidence" && state.loadingSales)
      return {
        data: undefined,
        isPending: true,
        error: null,
        isError: false,
        refetch: state.refetch,
      };
    if (key === "coaching-teams" && state.withTeam) data = [{ id: "t", name: "Field team" }];
    if (key === "v2-report")
      data = {
        ...report,
        created_at: "2026-12-01",
        call_count: state.reportCalls,
        report: {
          ...report.report,
          patterns: [],
          drill: { focus: "Practice", line_to_practice: "Example" },
        },
      };
    if (key === "v2-notifications")
      data = [true, false].map((read, i) => ({
        id: String(i),
        type: "coaching_report",
        message: `Saved report ${i}`,
        created_at: "2026-12-01",
        read,
      }));
    if (key === "coaching-call") data = call;
    if (key === "canonical-call-profiles" && call.coaching_stage !== "screened") {
      const ids = opts.queryKey[2] as string[];
      if (ids.includes(state.unavailableProfile))
        return {
          data: undefined,
          isPending: false,
          error: new Error("Timeout"),
          isError: true,
          refetch: state.refetch,
        };
      data = ids.map((id) => ({
        callId: id,
        reviewState: call.coaching_stage === "analyzing" ? "processing" : "partial",
        status: state.jobActive ? "processing" : "completed",
        jobActive: state.jobActive,
        runId: state.runId,
        rows:
          call.coaching_stage === "analyzing"
            ? []
            : [{ behavior: "clarification", current: { ...measurement, rateAvailable: true } }],
      }));
    }
    if (key === "canonical-explorer")
      data = {
        totalCalls: 20,
        eligibleCalls: 12,
        sequenceCalls: 3,
        ruleVersion: "canonical-v1",
        period: measurement.period,
        rows: ["clarification", "premature", "discovery", "next-step", "listening"].map(
          (behavior) => ({
            behavior,
            current: {
              ...measurement,
              observed: behavior === "listening" ? 0 : 5,
              sampleAdequate: behavior !== "next-step",
              eligible: behavior === "next-step" ? 0 : 20,
              rateAvailable: behavior !== "next-step",
              ...(state.multiObjection && behavior === "clarification"
                ? { eligible: 28, observed: 0, calls: 25 }
                : {}),
            },
            previous: measurement,
            comparable: false,
            observedCalls: behavior === "listening" ? 0 : 3,
            recurring: behavior !== "listening" && behavior !== "next-step",
            spread:
              behavior === "next-step"
                ? []
                : [
                    {
                      rep_id: "rep",
                      name: "Sam Live",
                      observed: behavior === "listening" ? 0 : 5,
                      eligible: 10,
                      calls: 3,
                    },
                  ],
            outcomes: [],
            examples:
              behavior === "listening" || behavior === "next-step"
                ? []
                : [
                    {
                      id: call.id,
                      run_id: "canonical-run",
                      anchor: 7,
                      title: "Real source",
                      rep_name: "Sam Live",
                      opportunity: "A verified source finding",
                      duration: 180,
                      occurred_at: call.created_at,
                      observations: 5,
                    },
                  ],
          }),
        ),
      };
    if (state.emptyHome && key === "canonical-explorer")
      data = {
        totalCalls: 0,
        eligibleCalls: 0,
        sequenceCalls: 0,
        ruleVersion: "canonical-v1",
        period: measurement.period,
        rows: [],
      };
    if (key === "reps")
      data = [
        { id: "rep", name: "Sam Live", user_id: "actor" },
        { id: "rep-2", name: "Alex Live" },
      ];
    if (key === "v2-home-calls")
      data = {
        calls: state.emptyHome ? [] : [call],
        total: state.emptyHome ? 0 : 1,
        nextOffset: null,
      };
    if (key === "behavior-definitions")
      data = [
        {
          id: "approved-clarification",
          behavior_key: "clarification",
          label: "Clarification",
          version: 1,
          source_family: "canonical",
          minimum_events: 5,
        },
      ];
    if (key === "v2-landscape")
      data = [
        {
          behavior: "clarification",
          label: "Clarification",
          definitionId: "definition",
          definitionVersion: 1,
          current: {
            ...measurement,
            rateAvailable: true,
            ...(opts.queryKey[2] === "rep-2" ? { observed: 104, eligible: 208 } : {}),
          },
          previous: measurement,
          comparable: false,
          limitation: "Insufficient sample",
        },
      ];
    return { data, isPending: false, error: null, isError: false, refetch: state.refetch };
  };
  return {
    ...actual,
    useQuery: query,
    useQueries: ({ queries }: { queries: Array<{ queryKey: readonly unknown[] }> }) =>
      queries.map(query),
    useQueryClient: () => ({
      refetchQueries: state.refetchQueries,
      invalidateQueries: vi.fn(),
      prefetchQuery: state.prefetch,
    }),
    useInfiniteQuery: (opts: { queryKey: readonly unknown[] }) => {
      const key = opts.queryKey[0];
      const scope = opts.queryKey[2] as { repId?: string; behavior?: string } | undefined;
      state.scopes.push(opts.queryKey);
      state.queryOptions.set(opts.queryKey[0], opts);
      if (key === "v2-team-publications" && state.savedTeamReport)
        return {
          data: {
            pages: [
              [
                {
                  id: "team-1",
                  title: "Field team · saved team publication",
                  periodStart: "2026-12-01",
                  periodEnd: "2026-12-08",
                  version: 2,
                },
              ],
            ],
          },
          isPending: false,
          error: null,
        };
      const pages =
        key === "v2-calls"
          ? [
              {
                calls: [
                  call,
                  ...Array.from({ length: state.extraCalls }, (_, index) => ({
                    ...call,
                    id: `call-${index + 1}`,
                  })),
                ],
                total: state.extraCalls + 1,
                nextOffset: null,
              },
            ]
          : key === "v2-reports"
            ? [
                {
                  reports: [
                    {
                      id: report.id,
                      rep_id: report.rep_id,
                      status: report.status,
                      period_start: report.period_start,
                      period_end: report.period_end,
                      call_count: report.call_count,
                      headline: report.report.headline,
                    },
                  ],
                  total: 1,
                  nextOffset: null,
                },
              ]
            : key === "v2-objectives"
              ? [[objective]]
              : key === "v2-knowledge"
                ? [[knowledge]]
                : key === "canonical-observations"
                  ? [
                      {
                        items:
                          call.coaching_stage !== "analyzing" &&
                          (scope?.repId === "rep" || (scope && "callIds" in scope))
                            ? [
                                {
                                  id: "canonical-event",
                                  rep_id: "rep",
                                  behavior_key: "clarification",
                                  explanation: "Answer came first.",
                                  evidence: {
                                    context: [],
                                    rep: [
                                      {
                                        turn_id: 7,
                                        text: "Here is the offer.",
                                        speaker: "rep",
                                        start_s: 5,
                                      },
                                    ],
                                    buyer: [],
                                  },
                                  run_id: state.runId,
                                  anchor: 7,
                                  call_id: call.id,
                                  opportunity: "The buyer asked for more detail.",
                                  observed: false,
                                },
                              ]
                            : [],
                        total: 0,
                        nextOffset: null,
                      },
                    ]
                  : [[]];
      return {
        data: { pages },
        isPending: false,
        error: null,
        hasNextPage: false,
        isFetchingNextPage: false,
        refetch: state.refetch,
      };
    },
  };
});
vi.mock("./use-live-evidence", () => ({
  useLiveEvidence: () => ({
    pending: false,
    error: null,
    retry: state.refetch,
    q: { data: { calls: [], runs: [] } },
    preferences: { data: { history_days: 60 } },
    feedback: { data: [] },
    disputes: { data: [] },
    data: { calls: [], runs: [] },
    summary: { usable: [], families: [] },
  }),
}));
import { LiveNotifications, LiveWorkspacePage } from "./LiveWorkspace";
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
let client: QueryClient;
let callView: { current: CallViewMemory | null };
beforeEach(() => {
  vi.clearAllMocks();
  callView = { current: null };
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  call.coaching_stage = "analyzed";
  state.scopes = [];
  state.queryOptions.clear();
  state.withTeam = false;
  state.savedTeamReport = false;
  state.loadingSales = false;
  state.needsSetup = false;
  state.reportCalls = 1;
  state.emptyHome = false;
  state.hasSchedule = false;
  state.jobActive = false;
  state.runId = "canonical-run";
  state.extraCalls = 0;
  state.unavailableProfile = "";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  vi.restoreAllMocks();
  act(() => root.unmount());
  client.clear();
  host.remove();
});
function render(
  area: Destination | "inbox",
  manager = true,
  view?: string,
  id?: string,
  setRepId?: (id: string | null) => void,
) {
  const context = {
    data: emptyWorkspace(),
    role: manager ? ("manager" as const) : ("representative" as const),
    service: {
      mode: "live",
      context: {
        organizationId: "org",
        userId: "actor",
        manager,
        representativeId: manager ? null : "rep",
      },
    } as FrontendService,
    location: { area: area === "inbox" ? ("home" as const) : area, view, id },
    sourceFilter: setRepId ? { repId: "rep", days: 60, setDays: vi.fn(), setRepId } : undefined,
    go: state.go,
    notify: vi.fn(),
    reload: vi.fn(),
    setData: vi.fn(),
    personalId: "rep",
    callView,
  };
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <WorkspaceContext.Provider value={context}>
          {area === "inbox" ? <LiveNotifications /> : <LiveWorkspacePage />}
        </WorkspaceContext.Provider>
      </QueryClientProvider>,
    ),
  );
}
describe("PR #11 layout with the live backend", () => {
  it.each([true, false])(
    "advances mounted Home and Calls windows for manager=%s and pins paged calls",
    async (manager) => {
      vi.useFakeTimers();
      try {
        for (const area of ["home", "calls"] as const) {
          const start = Date.parse("2026-12-28T15:00:00Z");
          vi.setSystemTime(start);
          render(area, manager);
          const home = area === "home";
          const options = state.queryOptions.get(home ? "v2-home-calls" : "v2-calls") as {
            queryFn: (args: { signal: AbortSignal; pageParam?: unknown }) => Promise<unknown>;
            getNextPageParam: (page: unknown) => unknown;
          };
          const signal = new AbortController().signal;
          const page = await options.queryFn({ signal });
          const checkCutoff = (seconds: number, offset: number) =>
            expect(state.readPage).toHaveBeenLastCalledWith(
              expect.objectContaining({
                repId: manager ? null : "rep",
                review: expect.objectContaining({
                  until: new Date(start + seconds * 1000).toISOString(),
                }),
              }),
              offset,
              signal,
            );
          checkCutoff(0, 0);
          state.refetch.mockClear();
          act(() => vi.advanceTimersByTime(60_000));
          expect(state.refetch).toHaveBeenCalled();
          await options.queryFn({ signal });
          checkCutoff(60, 0);
          if (!home) {
            await options.queryFn({ signal, pageParam: options.getNextPageParam(page) });
            checkCutoff(0, 20);
          }
        }
      } finally {
        vi.useRealTimers();
      }
    },
  );
  it.each([true, false])("keeps the saved scheduling link usable for manager=%s", (manager) => {
    render("reports", manager, "settings");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Report scheduling and delivery",
    );
    expect(host.querySelectorAll(".b2-report-controls button")).not.toHaveLength(0);
  });
  it.each([true, false])(
    "keeps a single file picker and duplicate warning for manager=%s",
    (manager) => {
      render("calls", manager, "import", undefined, manager ? vi.fn() : undefined);
      const dialog = document.querySelector('[role="dialog"]')!;
      expect(dialog.querySelectorAll('input[type="file"]')).toHaveLength(1);
      expect(dialog.textContent?.match(/avoid duplicates/g)).toHaveLength(1);
      expect(dialog.querySelectorAll("h2")).toHaveLength(1);
    },
  );
  it("discovers new reports while keeping paged archives stable and following active jobs", () => {
    render("reports");
    const options = state.queryOptions.get("v2-reports") as {
      refetchInterval: (q: unknown) => number | false;
    };
    const interval = (...states: string[]) =>
      options.refetchInterval({
        state: { data: { pages: states.map((status) => ({ reports: [{ status }] })) } },
      });
    expect(interval("completed")).toBe(60_000);
    expect(interval("completed", "completed")).toBe(false);
    expect(interval("completed", "running")).toBe(10_000);
  });
  it.each([true, false])(
    "separates a live job from retained findings for manager=%s",
    (manager) => {
      state.jobActive = true;
      render("calls", manager);
      expect(host.querySelector('[data-label="Review"]')?.textContent).toContain("Processing");
      expect(host.querySelector("aside")?.textContent).toContain("previous review");
      render("call", manager, undefined, call.id);
      expect(host.textContent).toContain("New analysis is in progress");
      expect(host.textContent).toContain("Retained evidence");
      expect(host.textContent).toContain("Here is the offer.");
      expect(host.textContent).not.toContain("Re-analyze");
      expect(host.textContent).not.toContain("Check behaviors again");
      state.jobActive = false;
      state.runId = "next-run";
      call.coaching_stage = "analysis_failed";
      render("call", manager, undefined, call.id);
      expect(host.textContent).not.toContain("New analysis is in progress");
      expect(host.textContent).not.toContain("Latest processing did not complete");
      expect(host.textContent?.includes("Re-analyze")).toBe(manager);
      expect(state.scopes).toContainEqual([
        "canonical-observations",
        "org",
        expect.objectContaining({ callIds: [call.id], revision: "next-run" }),
      ]);
      act(() => host.querySelector<HTMLButtonElement>(".b2-speech button")!.click());
      expect(state.go).toHaveBeenCalledWith("call", "canonical:next-run:7", call.id);
    },
  );
  it.each([true, false])("distinguishes empty and saved schedules for manager=%s", (manager) => {
    render("reports", manager, "schedule");
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("No report schedules yet.");
    expect(dialog.textContent?.includes("Create schedule")).toBe(manager);
    expect(state.scopes).toContainEqual(["report-schedules", "org", manager ? null : "rep"]);
    state.hasSchedule = true;
    render("reports", manager, "schedule");
    expect(dialog.textContent).not.toContain("No report schedules yet.");
    expect(dialog.textContent).toContain("7-day report · Enabled");
    expect(dialog.textContent?.includes("Pause schedule")).toBe(manager);
  });
  it.each([true, false])(
    "scopes imported outcomes and retains call provenance for manager=%s",
    (manager) => {
      render("prospects", manager);
      expect(host.textContent).toContain("Recorded outcomes");
      expect(host.querySelector("details a")?.getAttribute("href")).toBe(
        "/app/v2?area=call&id=live-call",
      );
      expect(host.querySelector("details")?.textContent).toContain("CSV record");
      expect(state.scopes).toContainEqual([
        "recorded-outcomes",
        "org",
        manager ? null : "rep",
        null,
      ]);
      render("call", manager, undefined, call.id);
      expect(state.scopes).toContainEqual(["recorded-outcomes", "org", "rep", call.id]);
      expect(host.textContent).toContain("Manager-recorded outcomes");
      expect(host.textContent).toContain("approved");
      expect(host.textContent).toContain("CSV record");
      expect(host.textContent).toContain("follow up");
      expect(host.querySelector('input[type="file"]')).toBeNull();
    },
  );
  it.each([true, false])(
    "restores Calls import focus after Escape for manager=%s",
    async (manager) => {
      render("calls", manager);
      const trigger = [...host.querySelectorAll("button")].find(
        (button) => button.textContent === "Import calls",
      )!;
      trigger.focus();
      act(() => trigger.click());
      expect(document.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(
        true,
      );
      act(() =>
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        ),
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    },
  );
  it.each([true, false])(
    "allows off-page outcomes before loading more calls for manager=%s",
    (manager) => {
      render("calls", manager);
      const select = host.querySelector<HTMLSelectElement>('[aria-label="Outcome"]')!;
      expect(select.querySelector('option[value="placed"]')).not.toBeNull();
      act(() => {
        select.value = "placed";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(state.scopes).toContainEqual([
        "v2-calls",
        "org",
        expect.objectContaining({ outcome: "placed", repId: manager ? null : "rep" }),
      ]);
    },
  );
  it("opens team access from empty manager home and hides it from representatives", () => {
    state.emptyHome = true;
    render("home", true);
    expect(host.querySelector(".studio-matrix")).toBeNull();
    expect(host.querySelector(".ed-columns")).toBeNull();
    expect(host.textContent).toContain("Import calls");
    const team = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Set up team access"),
    );
    expect(team).toBeDefined();
    act(() => team!.click());
    expect(state.go).toHaveBeenCalledWith("admin", "team", undefined);
    render("home", false);
    expect(host.textContent).not.toContain("Set up team access");
  });
  it("opens a CSV template with visible call IDs only for managers", () => {
    render("calls", false);
    expect(host.textContent).not.toContain("Import outcomes");
    render("calls", true);
    act(() =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "Import outcomes")!
        .click(),
    );
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Visible IDs live-call",
    );
  });
  it("opens the rep account by default without exposing manager settings", () => {
    render("admin", false);
    expect(host.textContent).toContain("Open account and security");
    expect(host.textContent).not.toContain("Manager access is required");
    expect(host.textContent).not.toContain("Billing");
  });
  it("links Studio billing to the plan tab and retains the Rep gate", () => {
    render("admin", true, "billing");
    const link = [...host.querySelectorAll("a")].find(
      (a) => a.textContent === "Open billing and invoices",
    );
    expect(link?.getAttribute("href")).toBe("/app/settings?tab=plan");
    render("admin", false, "billing");
    expect(host.textContent).toContain("Manager access is required");
    expect(host.textContent).not.toContain("Open billing and invoices");
  });
  it.each([true, false])("identifies saved notification states for manager=%s", (manager) => {
    render("inbox", manager);
    expect(state.scopes).toContainEqual(["v2-notifications", "actor", "org"]);
    const articles = [...host.querySelectorAll("article")];
    expect(articles).toHaveLength(2);
    for (const [i, label] of ["Read", "Unread"].entries()) {
      expect(articles[i].getAttribute("aria-label")).toContain(label);
      expect(articles[i].textContent).toContain(label);
      expect(articles[i].querySelector("p")?.textContent).toBe(`Saved report ${i}`);
    }
  });
  it("restores a saved chapter after the report mounts and preserves the reader's scroll on refresh", async () => {
    const original = window.location.href;
    const previous = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
    const scroll = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scroll,
    });
    const chapter = "publication-" + report.id + "-focus";
    try {
      window.history.replaceState(null, "", "#" + chapter);
      render("report", true, undefined, report.id);
      await new Promise(requestAnimationFrame);
      expect(scroll.mock.contexts).toEqual([document.getElementById(chapter)]);
      render("report", true, undefined, report.id);
      await new Promise(requestAnimationFrame);
      expect(scroll).toHaveBeenCalledTimes(1);
      const jump = host.querySelector<HTMLSelectElement>('[aria-label="Jump to report section"]')!;
      act(() => {
        jump.value = "publication-" + report.id;
        jump.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(window.location.hash).toBe("#publication-" + report.id);
    } finally {
      window.history.replaceState(null, "", original);
      if (previous) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", previous);
      else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    }
  });
  it.each([
    [1, "1 call"],
    [7, "7 calls"],
  ] as const)("renders %s calls consistently in every report format", (count, label) => {
    state.reportCalls = count;
    render("report", true, undefined, report.id);
    expect(host.querySelectorAll(".b2-report-reader .b2-publication-header + p")).toHaveLength(1);
    const format = host.querySelector<HTMLSelectElement>('[aria-label="Report presentation"]')!;
    for (const value of ["reader", "email", "print"]) {
      act(() => {
        format.value = value;
        format.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(host.querySelector(`.b2-publication-${value}`)?.textContent).toContain(
        ` · ${label} · saved`,
      );
    }
  });
  it.each([true, false])(
    "keeps the publication in place as sales data resolves for manager=%s",
    (manager) => {
      state.loadingSales = true;
      render("report", manager, undefined, report.id);
      const article = host.querySelector(".b2-publication");
      const layout = host.querySelector(".b2-report-layout")!;
      expect(host.querySelector(".b2-report-sales")?.textContent).toContain(
        "Checking sales records",
      );
      expect([...layout.children].map((n) => n.tagName)).toEqual(["NAV", "ARTICLE"]);
      state.loadingSales = false;
      render("report", manager, undefined, report.id);
      expect(layout.children[1]).toBe(article);
      expect(layout.querySelector(".b2-report-sales")).toBeNull();
      const jump = layout.querySelector<HTMLSelectElement>(
        'select[aria-label="Jump to report section"]',
      )!;
      for (const option of Array.from(jump.options).slice(1))
        expect(document.getElementById(option.value)).toBeTruthy();
      const select = host.querySelector<HTMLSelectElement>('[aria-label="Report presentation"]')!;
      for (const format of manager ? ["recipient", "email", "print"] : ["email", "print"]) {
        act(() => {
          select.value = format;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        expect(layout.children).toHaveLength(1);
        expect(layout.firstElementChild?.tagName).toBe("ARTICLE");
        expect(host.querySelector(".b2-report-sales")).toBeNull();
      }
    },
  );
  it.each([true, false])(
    "preloads only the chosen report under the same identity as the reader for manager=%s",
    (manager) => {
      render("reports", manager);
      const read = host.querySelector<HTMLButtonElement>(".b2-archive-row button")!;
      expect(state.prefetch).not.toHaveBeenCalled();
      act(() => read.focus());
      const key = ["v2-report", "org", report.id, manager ? null : "rep", "actor"];
      expect(state.prefetch).toHaveBeenCalledWith(expect.objectContaining({ queryKey: key }));
      act(() => read.click());
      expect(state.go).toHaveBeenCalledWith("report", undefined, report.id);
      render("report", manager, undefined, report.id);
      expect(state.scopes).toContainEqual(key);
    },
  );
  it("keeps verification and coaching setup after the review and off the transcript", () => {
    state.needsSetup = true;
    render("call", true, undefined, call.id);
    const order = host.querySelectorAll(
      '.sale-line, [data-finding-id], input[name="time"], [aria-label="Offer for conversation preview"]',
    );
    expect(order).toHaveLength(4);
    expect(order[0].classList.contains("sale-line")).toBe(true);
    expect(order[1].getAttribute("data-finding-id")).toBe("canonical-event");
    expect(order[2].closest("details")?.querySelector("summary")?.textContent).toBe(
      "Complete call details",
    );
    expect(order[3].closest("section")?.querySelector("h3")?.textContent).toBe(
      "Preview conversation coaching",
    );
    render("call", true, "transcript", call.id);
    expect(host.textContent).not.toContain("Complete call details");
    expect(host.textContent).not.toContain("Preview conversation coaching");
  });
  it("shows one review with transcript evidence, a practice line and a check", () => {
    render("call", true, undefined, call.id);
    const card = host.querySelector('[data-finding-id="canonical-event"]')!;
    expect(card.textContent).toContain("Here is the offer.");
    expect([...card.querySelectorAll("h3, details > summary")].map((h) => h.textContent)).toEqual([
      "Call evidence",
      "Try next",
      "Why it may matter",
      "Practice check",
    ]);
    const evidence = card.querySelector<HTMLDetailsElement>("details")!;
    expect(evidence.open).toBe(false);
    const focus = card.querySelector<HTMLButtonElement>(".b2-review-advice > button")!;
    expect(focus.textContent).toBe("Set coaching focus");
    act(() => focus.click());
    expect(state.go).toHaveBeenCalledWith("development", "create:clarification", "rep");
    const interpretation = card.querySelector(".bylda-interpretation p");
    expect(interpretation?.textContent).toContain("Answer came first.");
    expect(interpretation?.closest("details")).toBeNull();
    act(() => evidence.querySelector("summary")!.click());
    expect(evidence.open).toBe(true);
    expect(evidence.querySelector(".b2-speech")?.textContent).toContain("Here is the offer.");
    expect(card.textContent).toContain("next 5 objections");
    expect(host.textContent).not.toContain("Learning moments");
    act(() => card.querySelector<HTMLButtonElement>(".b2-speech button")!.click());
    expect(state.go).toHaveBeenCalledWith("call", "canonical:canonical-run:7", call.id);
  });
  it("opens the behavior list directly and keeps the drilldown scoped", () => {
    render("intelligence", true, "directory");
    const rows = host.querySelectorAll(".b2-review-row");
    expect(rows).toHaveLength(4);
    expect(rows[0].textContent).toContain("Checks understanding");
    expect(rows[0].textContent).toContain("0 of 20");
    expect(host.textContent).not.toContain("Outcome association");
    act(() => rows[1].querySelector<HTMLButtonElement>(".b2-behavior-choice")!.click());
    expect(host.querySelector("aside h2")?.textContent).toContain("Clarifies before answering");
    expect(host.querySelector(".b2-sequence")?.textContent).toContain("3 of 12 eligible calls");
    act(() => rows[0].querySelector<HTMLButtonElement>(".b2-link")!.click());
    expect(state.go).toHaveBeenCalledWith("calls", undefined, undefined, {
      behavior: "listening",
      repId: undefined,
    });
  });
  it("preserves the team filter when opening one rep’s call", () => {
    render("home");
    act(() => host.querySelector<HTMLButtonElement>(".ph-call button")!.click());
    expect(state.go).toHaveBeenLastCalledWith("call", undefined, call.id, {
      behavior: "listening",
    });
    act(() => host.querySelector<HTMLButtonElement>(".ph-play")!.click());
    expect(state.go).toHaveBeenLastCalledWith("call", "canonical:canonical-run:7", call.id, {
      behavior: "clarification",
    });
  });
  it.each([true, false])("opens the actual selected focus from Home for manager=%s", (manager) => {
    render("home", manager);
    act(() =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent?.includes(manager ? "Review evidence" : "Open coaching"))!
        .click(),
    );
    expect(state.go).toHaveBeenCalledWith("development", "focus", "objective");
  });
  it("starts a coaching plan for the highlighted rep and behavior", () => {
    render("home");
    const plan = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Plan coaching"),
    );
    act(() => plan!.click());
    expect(state.go).toHaveBeenCalledWith("development", "create:listening", "rep");
  });
  it.each(["home", "people"] as const)(
    "reserves a shared gutter for different count lengths on %s",
    (area) => {
      render(area);
      const table = host.querySelector<HTMLElement>(".studio-matrix table, .b2-landscape table")!;
      expect(table.style.getPropertyValue("--count-width")).toBe("7ch");
      const tracks = [...table.querySelectorAll<HTMLElement>(".b2-track")];
      expect(tracks.map((t) => t.previousElementSibling?.textContent)).toEqual(["2/4", "104/208"]);
      for (const track of tracks) {
        expect(track.querySelector("b")?.style.left).toBe("50%");
        expect(track.querySelector("i")?.style.left).toBe("50%");
      }
    },
  );
  it("leads with the lowest adequate rate and hides unsupported changes", () => {
    render("home");
    expect(host.querySelector("h1")?.textContent).toBe("Team intelligence");
    expect(host.querySelector(".studio-manager-focus h3")?.textContent).toContain(
      "Check understanding",
    );
    expect(host.querySelector(".studio-matrix")).not.toBeNull();
    expect(host.textContent).not.toContain("What changed");
    act(() => host.querySelector<HTMLButtonElement>(".ph-source")!.click());
    expect(state.go).toHaveBeenCalledWith("calls", undefined, undefined, { behavior: "listening" });
  });
  it("counts multiple objections in one call without presenting missed calls", () => {
    state.multiObjection = true;
    try {
      render("home");
      expect(host.querySelector(".ph-source strong")?.textContent).toBe(
        "0 of 28 objections clarified",
      );
      expect(host.querySelector(".ph-source .focus-result > span")?.textContent).toBe(
        "25 calls · AI estimate",
      );
      expect(host.querySelector(".studio-manager-focus")?.textContent).not.toContain("28 missed");
    } finally {
      state.multiObjection = false;
    }
  });
  it("keeps the manager at the selected example while cycling in either direction", () => {
    render("home");
    host.id = "b2-main";
    host.scrollTop = 420;
    host.scrollTo = vi.fn();
    for (const label of ["Next behavior", "Previous behavior"]) {
      act(() => host.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]')!.click());
      expect(host.scrollTo).not.toHaveBeenCalled();
      expect(host.scrollTop).toBe(420);
    }
  });
  it("switches the brief, graphic, and call filter together", () => {
    render("home");
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Next behavior"]')!.click());
    expect(host.querySelector(".studio-manager-focus h3")?.textContent).toContain(
      "Clarify objections",
    );
    expect(host.querySelector(".ph-source strong")?.textContent).toBe(
      "5 of 20 objections clarified",
    );
    expect(host.querySelector(".ph-source .focus-result > span")?.textContent).toBe(
      "3 calls · AI estimate",
    );
    expect(host.querySelector(".ed-imprint")?.getAttribute("aria-label")).toContain(
      "15 missed and 5 completed",
    );
    act(() => host.querySelector<HTMLButtonElement>(".ph-source")!.click());
    expect(state.go).toHaveBeenCalledWith("calls", undefined, undefined, {
      behavior: "clarification",
    });
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Previous behavior"]')!.click());
    expect(host.querySelector(".studio-manager-focus h3")?.textContent).toContain(
      "Check understanding",
    );
  });
  it.each([true, false])("toggles the monitor editor with a button (manager: %s)", (manager) => {
    render("development", manager, "monitors");
    const trigger = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "Create a monitor",
    )!;
    const editor = document.getElementById(trigger.getAttribute("aria-controls")!)!;
    expect(trigger.type).toBe("button");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(editor.hidden).toBe(true);
    act(() => trigger.click());
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(editor.hidden).toBe(false);
    expect(editor.textContent).toContain("Approved definition");
    expect(editor.querySelector("button")?.disabled).toBe(true);
    expect(host.textContent).not.toContain("No monitors yet");
    act(() => trigger.click());
    expect(editor.hidden).toBe(true);
    expect(trigger.textContent).toBe("Create a monitor");
  });
  it("keeps coaching tabs in the URL", () => {
    render("development");
    act(() =>
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Assignments")!.click(),
    );
    expect(state.go).toHaveBeenCalledWith("development", "assignments");
  });
  it("restores the fingerprint page and comparison after review, then clears them for a new queue", () => {
    state.extraCalls = 11;
    render("calls");
    const tab = (name: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
        (b) => b.textContent === name,
      )!;
    act(() => tab("Fingerprints").click());
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Next fingerprints"]')!.click());
    act(() => host.querySelector<HTMLInputElement>(".b2-live-fingerprint-select input")!.click());
    render("call", true, undefined, "call-9");
    render("calls");
    expect(tab("Fingerprints").getAttribute("aria-selected")).toBe("true");
    expect(host.querySelectorAll(".b2-live-fingerprint-card")).toHaveLength(3);
    expect(host.textContent).toContain("Compare (1/2)");
    act(() => tab("Missed").click());
    expect(host.textContent).toContain("Compare (0/2)");
    expect(host.querySelectorAll(".b2-live-fingerprint-card")).toHaveLength(9);
  });
  it("distinguishes stalled processing and only retries the original recording after consent", async () => {
    const invoke = vi
      .spyOn(edge, "invokeEdge")
      .mockResolvedValue({ call_id: call.id, coaching_stage: "queued" });
    const original = { ...call };
    try {
      Object.assign(call, {
        coaching_stage: "analyzing",
        coaching_updated_at: "2025-01-02T00:00:00Z",
        audio_path: "org/actor/live-call.mp3",
        transcript: null,
        hasTranscriptRecord: false,
      });
      render("calls");
      expect(host.querySelector('[data-label="Review"]')?.textContent).toContain(
        "No recent progress",
      );
      expect(host.textContent).not.toContain("Analysis is in progress");
      render("call", true, undefined, call.id);
      expect(host.textContent).not.toContain("Retry the saved transcript");
      const panel = host.querySelector('[aria-label="Transcription recovery"]')!;
      const retry = panel.querySelector("button")!;
      expect(retry.disabled).toBe(true);
      expect(invoke).not.toHaveBeenCalled();
      act(() => panel.querySelector("input")!.click());
      await act(async () => retry.click());
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(invoke).toHaveBeenCalledWith(
        "import-call",
        {
          organization_id: "org",
          import_id: call.id,
          rep_id: "rep",
          audio_path: call.audio_path,
          consent: true,
        },
        { retries: 0 },
      );
      expect(host.textContent).toContain("Transcription requested");
    } finally {
      Object.assign(call, original);
      delete call.hasTranscriptRecord;
    }
  });
  it("keeps a reviewed screening call playable without prompting either role to retry", () => {
    const original = { ...call };
    try {
      Object.assign(call, {
        coaching_stage: "screened",
        audio_path: "org/actor/live-call.mp3",
        transcript: null,
        insight: null,
      });
      for (const manager of [true, false]) {
        render("call", manager, undefined, call.id);
        expect(host.textContent).toContain("Automated screening only.");
        expect(host.textContent).not.toMatch(
          /Retry transcription|Re-analyze|Upload recording again|Waiting for a transcript/,
        );
      }
    } finally {
      Object.assign(call, original);
    }
  });
  it("keeps empty transcript receipts, other uploaders and live jobs out of recovery", () => {
    const original = { ...call };
    try {
      Object.assign(call, {
        coaching_stage: "analyzing",
        coaching_updated_at: "2025-01-02T00:00:00Z",
        audio_path: "org/actor/live-call.mp3",
        transcript: "",
        hasTranscriptRecord: true,
      });
      render("call", true, undefined, call.id);
      expect(host.textContent).toContain("saved without text");
      expect(host.textContent).not.toContain("Retry transcription");
      call.hasTranscriptRecord = false;
      render("call", false, undefined, call.id);
      expect(host.textContent).not.toContain("Retry transcription");
      call.audio_path = "org/other/live-call.mp3";
      render("call", true, undefined, call.id);
      expect(host.textContent).not.toContain("Retry transcription");
      call.audio_path = "org/actor/live-call.mp3";
      state.jobActive = true;
      render("call", true, undefined, call.id);
      expect(host.textContent).not.toContain("Retry transcription");
    } finally {
      Object.assign(call, original);
      delete call.hasTranscriptRecord;
    }
  });
  it("isolates draft filters and scopes report retries to the representative and validated dates", async () => {
    const generate = vi
      .spyOn(queries, "generateRepReport")
      .mockRejectedValue(new Error("Request timed out"));
    render("reports", true, "generate");
    const dialog = document.querySelector('[role="dialog"]')!;
    const submit = [...dialog.querySelectorAll("button")].find(
      (b) => b.textContent === "Generate report",
    )!;
    const rep = dialog.querySelector("select")!;
    const change = (input: HTMLInputElement | HTMLSelectElement, value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
    change(rep, "rep");
    expect(
      host.querySelector<HTMLSelectElement>('[aria-label="Report representative"]')!.value,
    ).toBe("");
    await act(async () => submit.click());
    await act(async () => submit.click());
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[0][2]).toBe(generate.mock.calls[1][2]);
    change(rep, "rep-2");
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
    await act(async () => submit.click());
    expect(generate.mock.calls[2][2]).not.toBe(generate.mock.calls[1][2]);
    act(() => dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    const [start, end] = dialog.querySelectorAll<HTMLInputElement>('input[type="date"]');
    change(start, "2023-01-01");
    change(end, "2099-01-01");
    expect(submit.disabled).toBe(true);
    change(end, "2024-02-01");
    expect(submit.disabled).toBe(true);
    change(end, "2023-01-15");
    await act(async () => submit.click());
    expect(generate).toHaveBeenLastCalledWith("rep-2", 14, expect.any(String), {
      start: "2023-01-01T00:00:00Z",
      end: "2023-01-15T00:00:00Z",
    });
    expect(generate.mock.calls[3][2]).not.toBe(generate.mock.calls[2][2]);
  });
  it("keeps duplicates out of the library and lets a manager open the counted recording", () => {
    render("calls", false);
    expect(host.textContent).not.toContain("Duplicate uploads");
    expect(state.queryOptions.has("duplicate-recordings")).toBe(false);
    render("calls", true);
    expect(host.querySelector("tbody")?.textContent).not.toContain("A review-only copy.");
    act(() =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "Duplicate uploads (1)")!
        .click(),
    );
    const modal = document.querySelector('[role="dialog"]')!;
    act(() => modal.querySelector("summary")!.click());
    expect(modal.textContent).toContain("A review-only copy.");
    act(() =>
      [...modal.querySelectorAll("button")]
        .find((b) => b.textContent?.includes("Open counted call"))!
        .click(),
    );
    expect(state.go).toHaveBeenCalledWith("call", undefined, "kept-123456");
  });
  it("sorts all calls before pagination and keeps comparison available", () => {
    render("calls");
    expect(state.scopes).toContainEqual([
      "v2-calls",
      "org",
      expect.objectContaining({ review: expect.objectContaining({ order: "Worth reviewing" }) }),
    ]);
    expect(host.querySelector(".b2-library-table th")?.textContent).toBe("Prospect");
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Table");
    expect(host.textContent).toContain("Compare (0/2)");
  });
  it("uses the same scoped calls and verified measurements in the fingerprint view", () => {
    render("calls", false);
    const scope = state.scopes.find((key) => Array.isArray(key) && key[0] === "v2-calls");
    act(() =>
      [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
        .find((button) => button.textContent === "Fingerprints")!
        .click(),
    );
    expect(scope).toEqual(["v2-calls", "org", expect.objectContaining({ repId: "rep" })]);
    const glyph = host.querySelector(".b2-live-fingerprints svg.b2-fingerprint-glyph");
    expect(glyph?.querySelector('[data-axis="clarification"]')?.getAttribute("data-measured")).toBe(
      "true",
    );
    expect(glyph?.querySelector('[data-axis="discovery"]')?.getAttribute("data-measured")).toBe(
      "false",
    );
    expect(glyph?.querySelector("[data-measured-shape]")).toBeNull();
  });
  it("plots observed zeroes while leaving unmeasured weeks blank", () => {
    render("intelligence", false, "trends");
    const chart = host.querySelector(".b2-weekly-trend");
    expect(chart?.querySelectorAll("li")).toHaveLength(8);
    expect(chart?.querySelectorAll("i")).toHaveLength(4);
    expect(chart?.querySelector("i")?.style.bottom).toBe("0%");
    expect(chart?.textContent).toContain("No data");
    expect(state.scopes).toContainEqual([
      "canonical-explorer",
      "org",
      expect.objectContaining({ days: 7, repId: "rep" }),
    ]);
  });
  it("keeps available fingerprints visible when a request fails and loads charts page by page", () => {
    state.extraCalls = 11;
    state.unavailableProfile = call.id;
    render("calls", true, "fingerprints");
    expect(host.querySelectorAll(".b2-live-fingerprint-card")).toHaveLength(9);
    expect(host.querySelectorAll(".b2-live-fingerprint-card .b2-fingerprint-glyph")).toHaveLength(
      6,
    );
    expect(host.textContent).toContain("Some fingerprints couldn’t load.");
    const loadedIds = () =>
      state.scopes
        .filter(
          (key): key is [string, string, string[]] =>
            Array.isArray(key) && key[0] === "canonical-call-profiles" && Array.isArray(key[2]),
        )
        .map((key) => key[2]);
    expect(loadedIds().every((batch) => batch.length <= 3)).toBe(true);
    expect(loadedIds().flat()).not.toContain("call-11");
    act(() =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Next fingerprints"]')!.click(),
    );
    expect(host.querySelectorAll(".b2-live-fingerprint-card")).toHaveLength(3);
    expect(loadedIds().flat()).toContain("call-11");
    expect(host.querySelector(".b2-live-fingerprint-open")?.getAttribute("aria-pressed")).toBe(
      "true",
    );
    const card = host.querySelector(".b2-call-preview.b2-overview")!;
    expect(card.textContent).not.toContain("Answer came first.");
    const [review, transcript] = card.querySelectorAll<HTMLButtonElement>(
      ".b2-overview-actions button",
    );
    act(() => review.click());
    expect(state.go).toHaveBeenLastCalledWith("call", undefined, "call-9");
    act(() => transcript.click());
    expect(state.go).toHaveBeenLastCalledWith("call", "transcript", "call-9");
  });
  it.each(["analysis_failed", "transcribed"])(
    "keeps verified findings when an older summary is %s",
    (stage) => {
      call.coaching_stage = stage;
      render("calls");
      expect(host.querySelector("tbody")?.textContent).toContain(
        "Clarifies before answering · 2 of 4",
      );
      expect(host.querySelector("tbody")?.textContent).toContain("Missed");
      expect(host.querySelector("aside")?.textContent).toContain("Answer came first.");
      render("call", true, undefined, call.id);
      expect(host.querySelector('[role="alert"]')).toBeNull();
      expect(host.textContent).not.toContain("Call analysis is being prepared");
    },
  );
  it.each([true, false])(
    "keeps the overview and both actions for every selected call for manager=%s",
    (manager) => {
      state.extraCalls = 2;
      render("calls", manager);
      const items = host.querySelectorAll<HTMLButtonElement>(".b2-library-table .b2-text-button");
      expect(items).toHaveLength(3);
      for (const [index, item] of [...items].entries()) {
        act(() => item.click());
        const panel = host.querySelector(".b2-call-preview.b2-overview")!;
        expect(panel.querySelector(".b2-call-outcome dd")?.textContent).toBe("follow up");
        const buttons = panel.querySelectorAll<HTMLButtonElement>(".b2-overview-actions > button");
        expect([...buttons].map((b) => b.textContent)).toEqual([
          "Open call review",
          "Read transcript",
        ]);
        act(() => buttons[1].click());
        expect(state.go).toHaveBeenLastCalledWith(
          "call",
          "transcript",
          index ? "call-" + index : call.id,
        );
      }
    },
  );
  it("opens the exact reviewed source in the call inspector", () => {
    render("calls");
    act(() =>
      host.querySelector<HTMLButtonElement>(".b2-library aside .b2-section .b2-link")!.click(),
    );
    expect(state.go).toHaveBeenCalledWith("call", "canonical:canonical-run:7", call.id);
  });
  it("opens the selected representative metric and routes each inspector action", async () => {
    render("people");
    const name = [
      ...host.querySelectorAll<HTMLButtonElement>(".b2-landscape tbody th button"),
    ].find((button) => button.textContent === "Sam Live")!;
    act(() => name.click());
    expect(state.go).toHaveBeenLastCalledWith("people", "dossier", "rep", { repId: "rep" });
    const metric = host.querySelector<HTMLButtonElement>(
      '[aria-label="Sam Live, Clarifies before answering"]',
    )!;
    act(() => metric.click());
    const inspector = document.querySelector(".b2-home-inspector")!;
    expect(inspector.querySelector("h2 .b2-overview-label")?.textContent).toBe("Sam Live");
    expect(inspector.querySelector("h2 .b2-skill-name")?.textContent).toBe(
      "Clarifies before answering",
    );
    expect(inspector.querySelectorAll(".b2-home-inspector-counts dd")).toHaveLength(2);
    expect(inspector.querySelector(".b2-overview-section .b2-overview-lead")?.textContent).toBe(
      "Answer came first.",
    );
    expect(inspector.querySelectorAll(".b2-overview-actions > .b2-button")).toHaveLength(2);
    expect(state.scopes).toContainEqual([
      "canonical-observations",
      "org",
      {
        repId: "rep",
        behavior: "clarification",
        since: measurement.period.start,
        until: measurement.period.end,
      },
    ]);
    const actions = [...inspector.querySelectorAll<HTMLButtonElement>("button")];
    act(() =>
      actions.find((button) => button.textContent?.startsWith("Open source exchange"))?.click(),
    );
    expect(state.go).toHaveBeenLastCalledWith("call", "canonical:canonical-run:7", call.id, {
      repId: "rep",
      behavior: "clarification",
    });
    act(() => actions.find((button) => button.textContent?.startsWith("Open Sam Live"))?.click());
    expect(state.go).toHaveBeenLastCalledWith("people", "dossier", "rep", { repId: "rep" });
    act(() => actions.find((button) => button.textContent === "Share with Sam Live")?.click());
    expect(state.go).toHaveBeenLastCalledWith("call", "share:canonical:canonical-run:7", call.id, {
      repId: "rep",
      behavior: "clarification",
    });
    act(() => actions.find((button) => button.textContent === "Set coaching focus")?.click());
    expect(state.go).toHaveBeenLastCalledWith("development", "create:clarification", "rep");
    act(() =>
      actions
        .find((button) => button.getAttribute("aria-label") === "Close behavior inspector")
        ?.click(),
    );
    expect(document.querySelector(".b2-home-inspector")).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(metric));
  });
  it("preselects the approved behavior and representative in a Home experiment", () => {
    render("development", true, "create:clarification", "rep-2");
    const planner = document.querySelector('[role="dialog"]')!;
    expect(planner.querySelector<HTMLInputElement>('input[type="number"]')?.value).toBe("15");
    expect(planner.querySelector("select")?.value).toBe("approved-clarification");
    expect(
      [...planner.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(
        (input) => input.checked,
      ),
    ).toEqual([false, true]);
  });
  it("renders the designed personal home with actual recent calls", () => {
    render("home", false);
    expect(host.querySelector("h1")?.textContent).toBe("Your development");
    expect(host.querySelector(".studio-rates h2")?.textContent).toBe("Behaviors");
    expect(host.querySelector(".studio-brief h2")?.textContent).toBe("A real objective");
    expect(host.textContent).not.toContain("Development briefing");
    expect(host.textContent).toContain("Live company");
    expect(host.textContent).not.toContain("Jordan Richards");
  });
  it("keeps call selection, inspector and server outcome filtering", () => {
    render("calls");
    expect(host.querySelector(".b2-library .b2-audit-panel")?.textContent).toContain(
      "Answer came first.",
    );
    const select = host.querySelector<HTMLSelectElement>('[aria-label="Outcome"]')!;
    act(() => {
      select.value = "follow_up";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(state.scopes).toContainEqual([
      "v2-calls",
      "org",
      expect.objectContaining({ outcome: "follow_up", organizationId: "org" }),
    ]);
  });
  it("opens the selected rep's measured calls from a behavior bar", () => {
    render("intelligence");
    const bar = host.querySelector<HTMLButtonElement>(".b2-ratio-row")!;
    expect(bar.textContent).toContain("Sam Live");
    act(() => bar.click());
    expect(state.go).toHaveBeenCalledWith("calls", undefined, undefined, {
      behavior: "listening",
      repId: "rep",
    });
  });
  it("opens a single rep focus without repeating its title in a one-row table", () => {
    render("development", false);
    expect(host.querySelector(".b2-objectives")).toBeNull();
    expect(host.querySelector(".b2-objective-detail h2")?.textContent).toBe("A real objective");
    expect(host.textContent).toContain("4 of 10 opportunities");
  });
  it("shows only one entry for each objective and its measured progress", () => {
    render("development");
    const row = host.querySelector(".b2-objectives tbody tr");
    expect(row?.getAttribute("data-selected")).toBe("true");
    expect(row?.textContent).toContain("4 of 10 chances");
    expect(row?.textContent).toContain("Sam Live");
  });
  it("keeps attribution visible when a long call outcome is collapsed", () => {
    const original = { ...call };
    try {
      const label =
        "A follow-up was booked for the buyer’s entire procurement team on Tuesday afternoon.";
      call.disposition = null;
      call.insight = {
        ...call.insight!,
        vertical_insights: {
          behavior_analysis: {
            final_state: { label, verification: "rep_reported", evidence: [{}] },
          },
        },
      };
      render("calls");
      const detail = host.querySelector<HTMLDetailsElement>(
        ".b2-call-preview details.b2-call-outcome",
      )!;
      expect(detail.open).toBe(false);
      expect(detail.querySelector("summary")?.textContent).toContain("Outcome · rep-reported");
      act(() => detail.querySelector("summary")!.click());
      expect(detail.open).toBe(true);
      expect(detail.querySelector("p")?.textContent).toBe(label);
      render("call", true, undefined, call.id);
      const review = host.querySelector<HTMLDetailsElement>(
        ".b2-call-review > header details.b2-call-outcome",
      )!;
      expect(review.open).toBe(false);
      expect(review.querySelector("summary")?.textContent).toContain("Outcome · rep-reported");
      expect(review.querySelector("p")?.textContent).toBe(label);
    } finally {
      Object.assign(call, original);
    }
  });
  it("shows rep-reported outcomes and never promotes the recording filename", () => {
    const original = { ...call };
    try {
      call.company = "No company";
      call.contactName = "CA187263.wav";
      call.insight = {
        ...call.insight!,
        vertical_insights: {
          behavior_analysis: {
            final_state: { label: "Meeting booked", verification: "rep_reported", evidence: [{}] },
          },
        },
      };
      call.disposition = null;
      render("calls");
      expect(host.textContent).not.toContain(".wav");
      expect(host.textContent).toContain("Meeting booked · rep-reported");
    } finally {
      Object.assign(call, original);
    }
  });
  it("shows the current processing state instead of presenting a retained insight as current", () => {
    call.coaching_stage = "analyzing";
    render("calls");
    expect(host.textContent).toContain("Analysis is in progress");
    expect(host.textContent).not.toContain("A saved call finding");
  });
  it("shows the team controls only on demand and clears approval when cancelled", () => {
    state.withTeam = true;
    render("reports");
    const section = host.querySelector(".b2-team-archive")!;
    const button = section.querySelector<HTMLButtonElement>("header button")!;
    const editor = document.getElementById(button.getAttribute("aria-controls")!)!;
    expect(section.querySelector(".b2-team-total")?.textContent).toBe("(0)");
    expect(editor.hidden).toBe(true);
    expect(section.textContent).not.toContain("No team reports saved");
    act(() => button.click());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(editor.hidden).toBe(false);
    expect(editor.querySelectorAll('input[type="date"]')).toHaveLength(2);
    const review = editor.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => review.click());
    expect(review.checked).toBe(true);
    expect(editor.querySelector("button")?.disabled).toBe(true);
    act(() => button.click());
    expect(editor.hidden).toBe(true);
    expect(review.checked).toBe(false);
  });
  it("lists the saved team once and keeps the team reader accessible", () => {
    state.savedTeamReport = true;
    render("reports");
    const section = host.querySelector(".b2-team-archive")!;
    expect(section.querySelector(".b2-team-total")?.textContent).toBe("(1)");
    const item = section.querySelector("article")!;
    expect(item.textContent?.match(/Field team/g)).toHaveLength(1);
    expect(item.textContent).toContain("v2");
    act(() => item.querySelector("button")!.click());
    expect(state.go).toHaveBeenCalledWith("report", "team", "team-1");
  });
  it("routes managers without teams to setup and hides the section from reps", () => {
    render("reports");
    const open = host.querySelector<HTMLButtonElement>(".b2-team-archive header button")!;
    expect(open.textContent).toContain("Team settings");
    act(() => open.click());
    expect(state.go).toHaveBeenCalledWith("admin", "team", undefined);
    render("reports", false);
    expect(host.querySelector(".b2-team-archive")).toBeNull();
  });
  it("uses the shared PR #11 archive row for authoritative saved publications", () => {
    render("reports");
    expect(host.querySelector(".b2-archive-row .b2-document-thumbnail")).not.toBeNull();
    expect(host.querySelector(".b2-archive-finding")?.textContent).toContain(
      "A saved report headline",
    );
  });
  it("preserves source guidance review in the knowledge inspector", () => {
    render("knowledge");
    expect(host.querySelector(".b2-intelligence-layout .b2-inspector")?.textContent).toContain(
      "Retained guidance text",
    );
    act(() =>
      [...host.querySelectorAll<HTMLButtonElement>(".b2-knowledge-collections nav button")]
        .find((button) => button.textContent?.startsWith("Needs review"))
        ?.click(),
    );
    expect(host.querySelector(".b2-intelligence-layout .b2-inspector")).toBeNull();
    act(() =>
      [...host.querySelectorAll<HTMLButtonElement>(".b2-knowledge-collections nav button")]
        .find((button) => button.textContent?.startsWith("Reviewed guidance"))
        ?.click(),
    );
    expect(host.querySelector(".b2-intelligence-layout .b2-inspector")?.textContent).toContain(
      "Retained guidance text",
    );
  });
  it("keeps objective lifecycle gates and planned-sample measurement", () => {
    render("development");
    expect(host.querySelector(".b2-measurements")?.textContent).toContain("4 of 10");
    const review = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === "Move to review",
    );
    expect(review?.disabled).toBe(true);
    const controls = review?.closest(".focus-controls");
    expect(controls?.querySelector(".focus-history summary")?.textContent).toBe("Focus history");
    expect(controls?.querySelector(".focus-transitions")?.contains(review!)).toBe(true);
  });
  it("keeps the current Calls filter when a manager opens and cancels creation", () => {
    const select = vi.fn();
    render("calls", true, undefined, undefined, select);
    act(() => host.querySelector<HTMLButtonElement>('button[aria-controls="ph-filters"]')!.click());
    const field = host.querySelector<HTMLSelectElement>('select[aria-label="Representative"]')!;
    act(() => {
      field.value = "add-rep";
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector("input")).not.toBeNull();
    act(() =>
      [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!.click(),
    );
    expect(field.value).toBe("rep");
    expect(select).not.toHaveBeenCalled();
  });
  it("opens the profile form in one click and closes it on cancel", () => {
    render("people");
    act(() =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "Add representative")!
        .click(),
    );
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('input[placeholder="Full name"]')).not.toBeNull();
    act(() =>
      [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!.click(),
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it("compares server-scoped representative measurements without substituting demo rates", () => {
    render("people");
    expect(host.querySelector("table")?.textContent).toContain("2/4");
    expect(host.querySelector("table")?.textContent).toContain("Not measured");
    act(() =>
      [...host.querySelectorAll<HTMLButtonElement>("table button")]
        .find((button) => button.textContent?.startsWith("Sam Live"))
        ?.click(),
    );
    expect(state.go).toHaveBeenCalledWith("people", "dossier", "rep", { repId: "rep" });
    const compare = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === "Compare representatives",
    )!;
    act(() => compare.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Sam Live");
    expect(dialog.textContent).toContain("Alex Live");
    expect(dialog.textContent).toContain("0 of 20");
    const columns = dialog.querySelectorAll(".b2-rep-comparison > div");
    expect(columns).toHaveLength(2);
    for (const column of columns) {
      const measures = [...column.querySelectorAll<HTMLButtonElement>(".b2-compare-measure")];
      expect(
        measures.map((measure) => measure.querySelector("span:last-of-type")?.textContent),
      ).toEqual([
        "Asks about needs",
        "Clarifies before answering",
        "Checks understanding",
        "Confirms next step",
      ]);
      expect(measures[3].disabled).toBe(true);
    }
    expect(state.scopes).toContainEqual(["v2-landscape", "org", "rep-2", 60]);
    const period = host.querySelector<HTMLSelectElement>('[aria-label="Profile source period"]')!;
    act(() => {
      period.value = "90";
      period.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(state.scopes).toContainEqual(["v2-landscape", "org", "rep", 90]);
    expect(state.scopes).toContainEqual(["v2-landscape", "org", "rep-2", 90]);
  });
  it("does not offer peer comparison or rep creation to representatives", () => {
    render("people", false);
    expect(host.textContent).not.toContain("Compare representatives");
    expect(host.textContent).not.toContain("Add representative");
    expect(host.textContent).not.toContain("Alex Live");
  });
});
