import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReportsIndex } from "./ReportsIndex";
import type { ReportPeriod } from "@/lib/coaching/report-views";

const state = vi.hoisted(() => ({ manager: false, rows: [] as unknown[], navigate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ currentOrgId: "org" }) }));
vi.mock("./use-saved-reports", () => ({
  useSavedReports: () => ({
    access: { manager: state.manager, rep: state.manager ? null : { id: "rep" } },
    query: { data: state.rows },
  }),
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: [] }) }));
vi.mock("@/lib/coaching/workspace", () => ({ teamsQuery: () => ({}) }));
vi.mock("@/lib/queries", () => ({ repsQuery: () => ({}) }));
vi.mock("@/components/app/FigmaPageViews", () => ({
  FigmaViewPicker: () => null,
  FigmaViewLink: () => null,
}));
vi.mock("./ReportSchedules", () => ({ ReportSchedules: () => null }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => state.navigate,
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/lib/coaching/calls", () => ({}));

const valid = {
  id: "original",
  rep_id: "rep",
  status: "completed",
  call_count: 1,
  period_start: "2030-01-01",
  period_end: "2030-01-08",
  created_at: "2030-01-09",
  report: {
    headline: "Saved original",
    drill: { focus: "Focus", line_to_practice: "Line" },
    patterns: [
      {
        title: "Clarify",
        what_happened: "Buyer asked",
        cited: [
          {
            call_id: "call",
            exchange_index: -1,
            rep_text: "Exact words",
            at: "00:03",
            start_s: 3,
            canonical_source: { run_id: "original-run", event_id: "original-event", turn_id: 7 },
          },
        ],
      },
    ],
  },
};
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.navigate.mockClear();
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
function show(reportId?: string, cadence?: ReportPeriod) {
  act(() => root.render(<ReportsIndex reportId={reportId} cadence={cadence} />));
}
it.each([true, false])(
  "keeps a saved report and canonical citation separate from malformed peers for manager=%s",
  (manager) => {
    state.manager = manager;
    for (const cadence of ["weekly", "daily", undefined] as const) {
      const end = cadence === "weekly" ? "08" : cadence === "daily" ? "02" : "01";
      state.rows = [
        {
          ...valid,
          id: "broken",
          period_start: "2030-02-01",
          period_end: "2030-02-" + end,
          report: { headline: {}, patterns: { unavailable: true } },
        },
        {
          ...valid,
          id: "nested",
          period_end: "2030-01-" + end,
          report: { ...valid.report, patterns: [{ ...valid.report.patterns[0], cited: [null] }] },
        },
        {
          ...valid,
          id: "other",
          period_end: "2030-01-" + end,
          created_at: "2030-01-10",
          report: { ...valid.report, headline: "Different valid report" },
        },
        { ...valid, period_end: "2030-01-" + end },
      ];
      show("original", cadence);
      const article = host.querySelector("article")!;
      expect(article.textContent).toContain("Saved original");
      expect(article.textContent).not.toContain("Different valid report");
      expect(article.textContent).toContain("Exact words");
      act(() => article.querySelector<HTMLButtonElement>("button.page30-source-link")!.click());
      expect(state.navigate).toHaveBeenLastCalledWith({
        to: "/app/v2",
        search: { area: "call", id: "call", view: "canonical:original-run:7" },
      });
      for (const id of ["broken", "nested", "missing"]) {
        show(id, cadence);
        expect(host.querySelector("article")).toBeNull();
        expect(host.textContent).toContain("This report is unavailable");
        expect(host.textContent).toContain("Return to report history");
      }
      show(undefined, cadence);
      expect(host.textContent).toContain("Different valid report");
      expect(host.querySelector('[data-report-card="nested"]')?.textContent).toContain(
        "Unavailable",
      );
    }
  },
);
