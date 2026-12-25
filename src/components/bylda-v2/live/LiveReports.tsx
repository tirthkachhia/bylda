import { SalesEvidence } from "./SalesEvidence";
import { salesDb } from "@/lib/bylda-v2/sales-service";
import { ReportArchiveRow } from "../ReportArchiveRow";
import { ReportCallCount, StoredPublication } from "./StoredPublication";
import { useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Modal, Notice } from "../primitives";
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
    [generate, setGenerate] = useState(location.view === "generate"),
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
  const generationKey = useRef(crypto.randomUUID());
  const q = useInfiniteQuery({
    queryKey: ["v2-reports", c.organizationId, rep],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      loadReportPage(c.organizationId, rep || null, pageParam, signal),
    getNextPageParam: (p) => p.nextOffset ?? undefined,
    refetchInterval: (s) =>
      s.state.data?.pages.some((p) => p.reports.some((r) => r.status === "running"))
        ? 10000
        : false,
  });
  const rows = [
    ...new Map((q.data?.pages.flatMap((p) => p.reports) ?? []).map((r) => [r.id, r])).values(),
  ];
  async function create() {
    if (!rep) return;
    setBusy(true);
    setError("");
    try {
      const result = await generateRepReport(
        rep,
        days,
        generationKey.current,
        aligned ? { start: `${sourceStart}T00:00:00Z`, end: `${sourceEnd}T00:00:00Z` } : undefined,
      );
      generationKey.current = crypto.randomUUID();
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
        <div>
          <h1>Reports</h1>
          <p>Saved coaching reports and the calls behind them.</p>
        </div>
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
          <Action primary onClick={() => setGenerate(true)}>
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
              <summary>{flagged.data.length} saved reports to check</summary>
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
            <section className="ph-card ph-report">
              <div>
                <h2>
                  {rep
                    ? "No saved reports for this rep"
                    : c.manager
                      ? "Build your first coaching report"
                      : "No reports yet"}
                </h2>
                <p>
                  {c.manager
                    ? "Review a rep’s progress and supporting calls. Save reports for the same dates to build a team summary."
                    : "Reports shared with you will appear here."}
                </p>
                {c.manager && (
                  <div className="b2-actions">
                    <Action primary onClick={() => setGenerate(true)}>
                      Create first report
                    </Action>
                    <Action onClick={() => setSchedules(true)}>Schedule a brief</Action>
                  </div>
                )}
              </div>
              <div className="ph-paper">
                <strong>Report preview</strong>
                {["Behavior summary", "Supporting calls", "Coaching priorities"].map((t) => (
                  <span key={t}>
                    {t}
                    <i />
                  </span>
                ))}
              </div>
            </section>
          ) : (
            <div className="b2-report-archive">
              <p className="b2-meta">
                REPORT ARCHIVE · {q.data?.pages[0]?.total ?? rows.length}{" "}
                {(q.data?.pages[0]?.total ?? rows.length) === 1 ? "REPORT" : "REPORTS"}
              </p>
              {rows.map((r) => (
                <ReportArchiveRow
                  key={r.id}
                  badge={
                    r.publication_cadence === "weekly"
                      ? "WEEK"
                      : r.publication_cadence === "monthly"
                        ? "MONTH"
                        : r.publication_cadence === "daily"
                          ? "DAY"
                          : "REPORT"
                  }
                  title={`${reps.data?.find((x) => x.id === r.rep_id)?.name ?? "Rep"} · coaching report`}
                  start={r.period_start}
                  end={r.period_end}
                  audience={[
                    r.publication_cadence ?? "Report",
                    r.status,
                    r.publication_version && "v" + r.publication_version,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  calls={r.call_count}
                  headline={
                    r.report?.headline ??
                    (r.status === "failed" ? "Report generation failed" : "Report processing")
                  }
                >
                  {r.status === "completed" && r.report ? (
                    <Go area="report" id={r.id}>
                      Read report
                    </Go>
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
            <Action disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
              Load more reports
            </Action>
          )}
        </QueryState>
      )}
      {c.manager && kind !== "personal" && <LiveTeamReports />}
      <Modal
        title="Generate a report"
        description="Choose a rep and reporting period. Your earlier reports stay in the archive."
        open={generate}
        onClose={() => {
          if (!busy) setGenerate(false);
        }}
      >
        <Field label="Representative">
          <select value={rep} onChange={(e) => setRep(e.target.value)}>
            <option value="">Choose a representative</option>
            {reps.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rolling reporting window">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </Field>
        <label className="b2-checkbox">
          <input type="checkbox" checked={aligned} onChange={(e) => setAligned(e.target.checked)} />
          Choose exact dates (UTC)
        </label>
        {aligned && (
          <>
            <Field label="Source start (UTC, inclusive)">
              <input
                type="date"
                value={sourceStart}
                onChange={(e) => setSourceStart(e.target.value)}
              />
            </Field>
            <Field label="Source end (UTC, exclusive)">
              <input type="date" value={sourceEnd} onChange={(e) => setSourceEnd(e.target.value)} />
            </Field>
          </>
        )}
        <Notice>The report uses verified findings from calls in the selected period.</Notice>
        {error && <p role="alert">{error}</p>}
        <Action
          disabled={
            !rep || busy || (aligned && (!sourceStart || !sourceEnd || sourceEnd <= sourceStart))
          }
          onClick={() => void create()}
        >
          {busy ? "Generating…" : "Generate report"}
        </Action>
      </Modal>
      <Modal
        title="Report scheduling and delivery"
        description="Actual saved schedules, channels and delivery status."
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

export function LiveReportReader() {
  const { service, location } = useWorkspace(),
    c = service.context!;
  const q = useQuery(
    liveReportQuery(c.organizationId, location.id ?? "", c.manager ? null : c.representativeId),
  );
  const [format, setFormat] = useState(
    location.view === "email" ? "email" : location.view === "print" ? "print" : "reader",
  );
  return (
    <>
      <div className="b2-toolbar b2-no-print">
        <Go area="reports">Back to archive</Go>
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
          <div className={`b2-report-layout b2-format-${format}`}>
            {format === "reader" && (
              <nav className="b2-report-contents" aria-label="Report contents">
                <strong>CONTENTS</strong>
                <a href={`#publication-${q.data.id}`}>Summary</a>
                {!!q.data.report.measures?.length && (
                  <a href={"#publication-" + q.data.id + "-coverage"}>Skills across calls</a>
                )}
                {(Array.isArray(q.data.report.patterns) ? q.data.report.patterns : []).map(
                  (p, i) => (
                    <a key={i} href={`#publication-${q.data!.id}-pattern-${i}`}>
                      {p.title}
                    </a>
                  ),
                )}
                {q.data.report.strength && (
                  <a href={"#publication-" + q.data.id + "-strength"}>
                    {q.data.report.strength.title}
                  </a>
                )}
                <a href={`#publication-${q.data.id}-focus`}>Practice this week</a>
                {!!q.data.report.call_reviews?.length && (
                  <a href={"#publication-" + q.data.id + "-calls"}>Call by call</a>
                )}
              </nav>
            )}
            {format === "reader" && <SalesEvidence report={q.data.id} />}
            {format === "recipient" && (
              <p className="b2-meta">Saved publication only · Live manager notes hidden</p>
            )}
            <StoredPublication
              row={q.data}
              org={c.organizationId}
              format={format === "recipient" ? "reader" : format}
            />
            {format === "reader" && (
              <aside className="b2-inspector">
                <p className="b2-meta">SAVED REPORT</p>
                <h2>Coverage and sources</h2>
                <p>
                  <ReportCallCount count={q.data.call_count} /> · {q.data.period_start} –{" "}
                  {q.data.period_end}
                </p>
                <Notice>
                  Every source link opens the retained evidence behind this publication. A newer
                  analysis never replaces its saved narrative.
                </Notice>
                <Go area="development">Review coaching focus</Go>
              </aside>
            )}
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
