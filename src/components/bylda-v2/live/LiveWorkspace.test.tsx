import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrontendService } from "@/lib/bylda-v2/types";
import type { CoachingCall } from "@/lib/coaching/calls";
import { emptyWorkspace } from "@/lib/bylda-v2/types";
import { WorkspaceContext, type Destination } from "../context";

const state = vi.hoisted(() => ({ scopes: [] as unknown[], go: vi.fn(), refetch: vi.fn() }));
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
  calls: 2,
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
vi.mock("@tanstack/react-query", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-query")>("@tanstack/react-query");
  const query = (opts: { queryKey: readonly unknown[] }) => {
    state.scopes.push(opts.queryKey);
    const key = opts.queryKey[0];
    let data: unknown = [];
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
              eligible: behavior === "next-step" ? 0 : 10,
              rateAvailable: behavior !== "next-step",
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
    if (key === "reps")
      data = [
        { id: "rep", name: "Sam Live", user_id: "actor" },
        { id: "rep-2", name: "Alex Live" },
      ];
    if (key === "v2-home-calls") data = { calls: [call], total: 1, nextOffset: null };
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
          current: measurement,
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
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
    useInfiniteQuery: (opts: { queryKey: readonly unknown[] }) => {
      const key = opts.queryKey[0];
      const scope = opts.queryKey[2] as { repId?: string; behavior?: string } | undefined;
      state.scopes.push(opts.queryKey);
      const pages =
        key === "v2-calls"
          ? [{ calls: [call], total: 1, nextOffset: null }]
          : key === "v2-reports"
            ? [{ reports: [report], total: 1, nextOffset: null }]
            : key === "v2-objectives"
              ? [[objective]]
              : key === "v2-knowledge"
                ? [[knowledge]]
                : key === "canonical-observations"
                  ? [
                      {
                        items:
                          scope?.repId === "rep" && scope.behavior === "clarification"
                            ? [
                                {
                                  id: "canonical-event",
                                  run_id: "canonical-run",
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
import { LiveWorkspacePage } from "./LiveWorkspace";
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.clearAllMocks();
  call.coaching_stage = "analyzed";
  state.scopes = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
function render(area: Destination, manager = true, view?: string, id?: string) {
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
    location: { area, view, id },
    go: state.go,
    notify: vi.fn(),
    reload: vi.fn(),
    setData: vi.fn(),
    personalId: "rep",
    callView: { current: null },
  };
  act(() =>
    root.render(
      <WorkspaceContext.Provider value={context}>
        <LiveWorkspacePage />
      </WorkspaceContext.Provider>,
    ),
  );
}
describe("PR #11 layout with the live backend", () => {
  it("opens real Intelligence destinations from the directory and respects workspace roles", () => {
    render("intelligence", true, "directory");
    const cards = [...host.querySelectorAll<HTMLButtonElement>(".b2-intelligence-destination")];
    expect(cards).toHaveLength(4);
    expect(cards[0].textContent).toContain("12 calls with eligible evidence");
    act(() => cards[0].click());
    expect(state.go).toHaveBeenLastCalledWith("intelligence", "behavior");
    act(() => cards[1].click());
    expect(state.go).toHaveBeenLastCalledWith("people", undefined);
    render("intelligence", false, "directory");
    expect(host.querySelectorAll(".b2-intelligence-destination")).toHaveLength(3);
    expect(host.textContent).not.toContain("People intelligence");
  });
  it("shows all five landscape metrics, real spread and a measured zero without inventing period change", () => {
    render("intelligence");
    const table = host.querySelector(".b2-behavioral-table")!;
    expect(table.querySelectorAll("tbody tr")).toHaveLength(5);
    expect(table.textContent).toContain("Occurrence");
    expect(table.textContent).toContain("50.0%");
    expect(table.textContent).toContain("0.0%");
    expect(table.textContent).toContain("Not measured");
    expect(table.querySelector('[aria-label="Sam Live: 0/10"]')).not.toBeNull();
    expect(host.textContent).toContain("Period change is unavailable");
    expect(table.textContent).not.toContain("+15pp");
  });
  it("renders the fingerprint lens as polygon conversation rows with full matching-cohort metrics", () => {
    render("calls");
    const lens = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent === "Fingerprints",
    )!;
    act(() => lens.click());
    expect(host.querySelector(".b2-fingerprint-item > svg.b2-fingerprint-glyph")).not.toBeNull();
    expect(host.querySelector(".b2-fingerprint-description")?.textContent).toContain(
      "Live company",
    );
    expect(host.textContent).toContain("dashed = matching cohort rate");
    expect(host.querySelector(".b2-calls-exploration > .b2-inspector")).toBeNull();
  });
  it("groups patterns by full source counts and opens the precise canonical source", () => {
    render("calls");
    act(() =>
      Array.from(host.querySelectorAll("button"))
        .find((button) => button.textContent === "Patterns")!
        .click(),
    );
    expect(host.querySelectorAll(".b2-pattern-group")).toHaveLength(5);
    expect(host.textContent).toContain("5 observations · 3 conversations");
    expect(host.textContent).toContain("0/10 eligible · 0.0%");
    act(() => (host.querySelector(".b2-pattern-conversation") as HTMLButtonElement).click());
    expect(state.go).toHaveBeenCalledWith("call", "canonical:canonical-run:7", call.id);
  });
  it("renders the designed team overview and keeps insufficient rates unavailable", () => {
    render("home");
    expect(host.querySelector(".b2-home-intro")).not.toBeNull();
    expect(host.querySelector(".b2-home-main .b2-landscape")).not.toBeNull();
    expect(host.querySelector(".b2-home-landscape .b2-home-measurements")).not.toBeNull();
    expect(host.textContent).toContain("Sam Live");
    expect(host.textContent).not.toContain("2/4");
    expect(host.textContent).not.toContain("Discovery is improving");
  });
  it("opens the selected representative metric and routes each inspector action", async () => {
    render("home");
    const name = [
      ...host.querySelectorAll<HTMLButtonElement>(".b2-landscape tbody th button"),
    ].find((button) => button.textContent === "Sam Live")!;
    act(() => name.click());
    expect(state.go).toHaveBeenLastCalledWith("people", "dossier", "rep");
    const metric = host.querySelector<HTMLButtonElement>(
      '[aria-label="Sam Live, Objection clarification"]',
    )!;
    act(() => metric.click());
    const inspector = document.querySelector(".b2-home-inspector")!;
    expect(inspector.textContent).toContain("Sam Live · Objection clarification");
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
    expect(state.go).toHaveBeenLastCalledWith("call", "canonical:canonical-run:7", call.id);
    act(() => actions.find((button) => button.textContent?.startsWith("Open Sam Live"))?.click());
    expect(state.go).toHaveBeenLastCalledWith("people", "dossier", "rep");
    act(() => actions.find((button) => button.textContent === "Share with Sam Live")?.click());
    expect(state.go).toHaveBeenLastCalledWith("call", "share:canonical:canonical-run:7", call.id);
    act(() => actions.find((button) => button.textContent === "Create experiment")?.click());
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
    expect(planner.querySelector("select")?.value).toBe("approved-clarification");
    expect(
      [...planner.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(
        (input) => input.checked,
      ),
    ).toEqual([false, true]);
  });
  it("renders the designed personal home with actual recent calls", () => {
    render("home", false);
    expect(host.querySelector(".b2-personal-home")).not.toBeNull();
    expect(host.textContent).toContain("Live company");
    expect(host.textContent).not.toContain("Jordan Richards");
  });
  it("keeps call selection, inspector and server outcome filtering", () => {
    render("calls");
    expect(host.querySelector(".b2-calls-layout .b2-inspector")?.textContent).toContain(
      "A saved call finding",
    );
    const select = host.querySelector<HTMLSelectElement>('[aria-label="Outcome"]')!;
    act(() => {
      select.value = "follow_up";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(state.scopes).toContainEqual([
      "v2-calls",
      expect.objectContaining({ outcome: "follow_up", organizationId: "org" }),
    ]);
  });
  it("renders both speaker lanes and opens the exact retained turn from the inspector", () => {
    const insight = call.insight!;
    try {
      call.insight = {
        ...insight,
        vertical_insights: {
          behavior_analysis: {
            run_id: "retained-run",
            coverage: { complete: true },
            events: [
              {
                rep_behavior: "Asked a follow-up question",
                rep_evidence: [
                  { turn_id: 4, speaker: "rep", text: "What made you hesitate?", start_s: 8 },
                ],
                buyer_evidence: [
                  { turn_id: 5, speaker: "customer", text: "The timeline.", start_s: 10 },
                ],
              },
            ],
          },
        },
      };
      render("calls");
      expect(host.querySelector(".b2-calls-table th")?.textContent).toBe("Conversation");
      expect(host.querySelector(".b2-calls-table .b2-event-representative")).not.toBeNull();
      expect(host.querySelector(".b2-calls-table .b2-event-buyer")).not.toBeNull();
      act(() => host.querySelector<HTMLButtonElement>(".b2-inspector .b2-event-buyer")!.click());
      expect(state.go).toHaveBeenCalledWith("call", "source:retained-run:5", call.id);
    } finally {
      call.insight = insight;
    }
  });
  it("shows the current processing state instead of presenting a retained insight as current", () => {
    call.coaching_stage = "analyzing";
    render("calls");
    expect(host.textContent).toContain("Analysis is in progress");
    expect(host.textContent).not.toContain("A saved call finding");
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
  });
  it("compares server-scoped representative measurements without substituting demo rates", () => {
    render("people");
    expect(host.querySelector("table")?.textContent).toContain("5/10");
    expect(host.querySelector("table")?.textContent).toContain("0/10");
    act(() =>
      [...host.querySelectorAll<HTMLButtonElement>("table button")]
        .find((button) => button.textContent?.startsWith("Sam Live"))
        ?.click(),
    );
    expect(state.go).toHaveBeenCalledWith("people", "dossier", "rep");
    const compare = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === "Compare representatives",
    )!;
    act(() => compare.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Sam Live");
    expect(dialog.textContent).toContain("Alex Live");
    expect(dialog.textContent).toContain("Not measured");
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
