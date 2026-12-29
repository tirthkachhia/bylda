import { reportingWindow } from "../../../../supabase/functions/_shared/coaching/report-window";
import { SalesEvidence } from "./SalesEvidence";
import { salesDb } from "@/lib/bylda-v2/sales-service";
import { ReportArchiveRow } from "../ReportArchiveRow";
import { StoredPublication } from "./StoredPublication";
import { useEffect, useRef, useState } from "react";
import type { RepReport } from "@/lib/coaching/types";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Modal } from "../primitives";
import { QueryState } from "./QueryState";
import { loadReportPage, liveReportQuery } from "@/lib/bylda-v2/live-reports";
import { generateRepReport, repsQuery } from "@/lib/queries";
import { LiveReportSchedules } from "./LiveReportSchedules";
import { DeliveryChannels } from "@/components/app/coaching/DeliveryChannels";
import { LiveTeamReports, LiveTeamReportReader } from "./LiveTeamReports";

export function LiveReports() {
  const { service, go, location } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const [rep, setRep] = useState(c.manager ? "" : (c.representativeId ?? "")),
    [draftRep, setDraftRep] = useState(""),
    [generate, setGenerate] = useState(c.manager && location.view === "generate"),
    [schedules, setSchedules] = useState(
      ["schedule", "settings", "delivery"].includes(location.view ?? ""),
    ),
    [days, setDays] = useState(7),
    [aligned, setAligned] = useState(false),
    [sourceStart, setSourceStart] = useState(""),
    [sourceEnd, setSourceEnd] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const reps = useQuery(repsQuery(c.organizationId));
  const [kind, setKind] = useState(c.manager && location.view === "team" ? "team" : "all");
  const flagged = useQuery({
    queryKey: ["reports-to-review", c.organizationId, c.userId, rep],
    enabled: c.manager,
    refetchInterval: 60_000,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await salesDb()
        .rpc("coaching_reports_to_review", { p_org: c.organizationId, p_rep: rep || null })
        .abortSignal(signal);
      if (error || !Array.isArray(data)) throw new Error("Review status unavailable");
      return data as { id: string; date: string; issue: string }[];
    },
  });
  // Keep the request key across uncertain responses, scoped to the exact request.
  const generationKeys = useRef(new Map<string, string>());
  const dates = aligned
    ? { start: `${sourceStart}T00:00:00Z`, end: `${sourceEnd}T00:00:00Z` }
    : undefined;
  const today = new Date().toISOString().slice(0, 10);
  let windowError = "";
  let duration = days;
  if (dates && sourceStart && sourceEnd) {
    try {
      duration = reportingWindow(days, dates.start, dates.end).days;
    } catch {
      windowError =
        sourceEnd <= sourceStart
          ? "Choose an end date after the start date."
          : sourceEnd > today
            ? "Choose today or an earlier UTC end date."
            : "Choose a range of 1 to 365 days.";
    }
  }
  const canCreate =
    c.manager && draftRep && !busy && (!aligned || (sourceStart && sourceEnd && !windowError));
  const q = useInfiniteQuery({
    queryKey: ["v2-reports", c.organizationId, rep, c.userId, c.manager],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      loadReportPage(c.organizationId, rep || null, pageParam, signal),
    getNextPageParam: (p) => p.nextOffset ?? undefined,
    refetchInterval: (s) => {
      const pages = s.state.data?.pages;
      if (pages?.some((p) => p.reports.some((r) => r.status === "running"))) return 10_000;
      // Don't shift the archive under a reader browsing older pages.
      return kind !== "team" && pages?.length === 1 ? 60_000 : false;
    },
    refetchIntervalInBackground: false,
  });
  const rows = [
    ...new Map((q.data?.pages.flatMap((p) => p.reports) ?? []).map((r) => [r.id, r])).values(),
  ];
  const prepare = (id: string) => {
    void qc.prefetchQuery(
      liveReportQuery(c.organizationId, id, c.manager ? null : c.representativeId, c.userId),
    );
  };
  async function create() {
    if (!canCreate) return;
    setBusy(true);
    setError("");
    try {
      const scope = JSON.stringify([draftRep, duration, dates]);
      const key = generationKeys.current.get(scope) ?? crypto.randomUUID();
      generationKeys.current.set(scope, key);
      const result = await generateRepReport(draftRep, duration, key, dates);
      generationKeys.current.delete(scope);
      await qc.invalidateQueries({ queryKey: ["v2-reports"] });
      setGenerate(false);
      go("report", undefined, result.report_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Report generation failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="studio-page-title">
        <h1>Reports</h1>
      </header>
      <SalesEvidence rep={rep || null} days={60} />
      <div className="b2-toolbar b2-report-controls">
        <select aria-label="Report type" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="all">All reports</option>
          <option value="personal">Personal</option>
          {c.manager && <option value="team">Team</option>}
        </select>
        {c.manager && (
          <select
            aria-label="Report representative"
            value={rep}
            onChange={(e) => setRep(e.target.value)}
          >
            <option value="">All representatives</option>
            {reps.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
        <span className="b2-spacer" />
        <Action onClick={() => setSchedules(true)}>Schedules</Action>
        {c.manager && (
          <Action
            primary
            onClick={() => {
              setDraftRep(rep);
              setError("");
              setGenerate(true);
            }}
          >
            <img src="/figma/master-plus.svg" alt="" /> Generate report
          </Action>
        )}
      </div>
      {c.manager &&
        kind !== "team" &&
        (flagged.error ? (
          <button className="b2-link" onClick={() => void flagged.refetch()}>
            Retry report checks
          </button>
        ) : (
          !!flagged.data?.length && (
            <details className="sales-panel">
              <summary>
                {flagged.data.length} {flagged.data.length === 1 ? "report needs" : "reports need"}{" "}
                review
              </summary>
              {flagged.data.map((r) => (
                <button
                  className="sale-row"
                  key={r.id}
                  onClick={() => go("report", undefined, r.id)}
                >
                  {r.date} · {r.issue} ↗
                </button>
              ))}
            </details>
          )
        ))}
      {kind !== "team" && (
        <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
          {!rows.length ? (
            <Empty title={rep && c.manager ? "No reports for this rep" : "No reports yet"} />
          ) : (
            <div className="b2-report-archive">
              <p className="b2-meta">
                {q.data?.pages[0]?.total ?? rows.length}{" "}
                {(q.data?.pages[0]?.total ?? rows.length) === 1 ? "report" : "reports"}
              </p>
              {rows.map((r) => (
                <ReportArchiveRow
                  key={r.id}
                  title={reps.data?.find((x) => x.id === r.rep_id)?.name ?? "Coaching report"}
                  start={r.period_start}
                  end={r.period_end}
                  audience={[
                    r.publication_cadence === "custom" ? null : r.publication_cadence,
                    r.status === "completed" ? null : r.status,
                    r.publication_version && r.publication_version > 1
                      ? "v" + r.publication_version
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  calls={r.call_count}
                  headline={
                    r.headline ??
                    (r.status === "failed"
                      ? "Report generation failed"
                      : r.status === "completed"
                        ? "Saved coaching report"
                        : "Report processing")
                  }
                >
                  {r.status === "completed" ? (
                    <button
                      className="b2-link"
                      onMouseEnter={() => prepare(r.id)}
                      onFocus={() => prepare(r.id)}
                      onClick={() => go("report", undefined, r.id)}
                    >
                      Read report <span aria-hidden="true">›</span>
                    </button>
                  ) : r.status === "failed" ? (
                    <p role="alert">{r.error_message ?? "Report generation failed."}</p>
                  ) : (
                    <p role="status">Generation is in progress.</p>
                  )}
                </ReportArchiveRow>
              ))}
            </div>
          )}
          {q.hasNextPage && (
            <Action disabled={q.isFetching} onClick={() => void q.fetchNextPage()}>
              Load more reports
            </Action>
          )}
        </QueryState>
      )}
      {c.manager && kind !== "personal" && <LiveTeamReports />}
      <Modal
        title="Generate a report"
        open={generate}
        onClose={() => {
          if (busy) return;
          setGenerate(false);
          if (location.view === "generate") go("reports");
        }}
      >
        <fieldset disabled={busy} onChange={() => setError("")}>
          <Field label="Representative">
            <select value={draftRep} onChange={(e) => setDraftRep(e.target.value)}>
              <option value="">Choose a representative</option>
              {reps.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          {!aligned && (
            <Field label="Report period">
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </select>
            </Field>
          )}
          <label className="b2-checkbox">
            <input
              type="checkbox"
              checked={aligned}
              onChange={(e) => setAligned(e.target.checked)}
            />
            Choose exact dates (UTC)
          </label>
          {aligned && (
            <>
              <Field label="Source start (UTC, inclusive)">
                <input
                  type="date"
                  max={today}
                  value={sourceStart}
                  onChange={(e) => setSourceStart(e.target.value)}
                />
              </Field>
              <Field label="Source end (UTC, exclusive)">
                <input
                  type="date"
                  max={today}
                  value={sourceEnd}
                  onChange={(e) => setSourceEnd(e.target.value)}
                />
              </Field>
            </>
          )}

          {aligned && !windowError && sourceStart && sourceEnd && (
            <p className="b2-meta">
              {duration} {duration === 1 ? "day" : "days"} · End date excluded
            </p>
          )}
        </fieldset>
        {(windowError || error) && <p role="alert">{windowError || error}</p>}
        <Action disabled={!canCreate} onClick={() => void create()}>
          {busy ? "Generating…" : "Generate report"}
        </Action>
      </Modal>
      <Modal
        title="Report scheduling and delivery"
        open={schedules}
        onClose={() => {
          setSchedules(false);
          if (location.view) go("reports");
        }}
      >
        <LiveReportSchedules />
        <DeliveryChannels />
      </Modal>
    </>
  );
}

function ReportContents({ id, report }: { id: string; report: RepReport }) {
  const root = "publication-" + id;
  // The browser can resolve the fragment before the report fetch finishes.
  // Wait for the workspace's initial scroll restoration, then honor this publication only.
  useEffect(() => {
    const target = document.getElementById(window.location.hash.slice(1));
    if (!target || !document.getElementById(root)?.contains(target)) return;
    const frame = requestAnimationFrame(() => {
      if (window.location.hash === "#" + target.id) target.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [root]);
  const sections = [{ id: root, title: "Summary" }];
  if (report.measures?.length)
    sections.push({ id: root + "-coverage", title: "Skills across calls" });
  if (Array.isArray(report.patterns))
    report.patterns.forEach((p, i) => {
      if (typeof p?.title === "string")
        sections.push({ id: root + "-pattern-" + i, title: p.title });
    });
  if (typeof report.strength?.title === "string")
    sections.push({ id: root + "-strength", title: report.strength.title });
  sections.push({ id: root + "-focus", title: "Practice this week" });
  if (report.call_reviews?.length) sections.push({ id: root + "-calls", title: "Call by call" });
  return (
    <nav className="b2-report-contents b2-no-print" aria-label="Report contents">
      <strong>Contents</strong>
      {sections.map((section) => (
        <a key={section.id} href={"#" + section.id}>
          {section.title}
        </a>
      ))}
      <select
        aria-label="Jump to report section"
        value=""
        onChange={(event) => {
          const target = event.currentTarget.value;
          if (window.location.hash === "#" + target)
            document.getElementById(target)?.scrollIntoView({ block: "start" });
          else window.location.hash = target;
        }}
      >
        <option disabled value="">
          Jump to section
        </option>
        {sections.map((section) => (
          <option key={section.id} value={section.id}>
            {section.title}
          </option>
        ))}
      </select>
    </nav>
  );
}

export function LiveReportReader() {
  const { service, location } = useWorkspace(),
    c = service.context!;
  const q = useQuery(
    liveReportQuery(
      c.organizationId,
      location.id ?? "",
      c.manager ? null : c.representativeId,
      c.userId,
    ),
  );
  const [format, setFormat] = useState(
    location.view === "email" ? "email" : location.view === "print" ? "print" : "reader",
  );
  return (
    <>
      <div className="b2-toolbar b2-no-print b2-reader-actions">
        <Go area="reports">All reports</Go>
        {format === "reader" && <Go area="development">Coaching</Go>}
        <select
          aria-label="Report presentation"
          value={format}
          onChange={(e) => setFormat(e.target.value)}
        >
          <option value="reader">Reader</option>
          {c.manager && <option value="recipient">Rep preview</option>}
          <option value="email">Email preview</option>
          <option value="print">Print layout</option>
        </select>
        <Action
          onClick={() => {
            setFormat("print");
            requestAnimationFrame(() => window.print());
          }}
        >
          Print / save PDF
        </Action>
      </div>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {q.data?.status === "completed" && q.data.report ? (
          <div className="b2-report-reader">
            {format === "reader" && (
              <div className="b2-report-sales b2-no-print">
                <SalesEvidence report={q.data.id} />
              </div>
            )}
            {format === "recipient" && <p className="b2-meta b2-no-print">Manager notes hidden</p>}
            <div className={`b2-report-layout b2-format-${format}`}>
              {format === "reader" && <ReportContents id={q.data.id} report={q.data.report} />}
              <StoredPublication
                row={q.data}
                org={c.organizationId}
                format={format === "recipient" ? "reader" : format}
              />
            </div>
          </div>
        ) : c.manager ? (
          <LiveTeamReportReader />
        ) : (
          <Empty title="The requested report snapshot is unavailable" />
        )}
      </QueryState>
    </>
  );
}
