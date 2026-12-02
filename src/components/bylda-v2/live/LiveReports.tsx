import { StoredPublication } from "./StoredPublication";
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
      <h1>Report publications</h1>
      {c.manager && <LiveTeamReports />}
      <div className="b2-toolbar">
        {c.manager && (
          <select
            aria-label="Report representative"
            value={rep}
            onChange={(e) => setRep(e.target.value)}
          >
            <option value="">All authorized representatives</option>
            {reps.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
        <Action onClick={() => setSchedules(true)}>Schedules and delivery</Action>
        {c.manager && (
          <Action primary onClick={() => setGenerate(true)}>
            Generate report
          </Action>
        )}
      </div>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {!rows.length ? (
          <Empty title="No saved reports yet" />
        ) : (
          rows.map((r) => (
            <article className="b2-card" key={r.id}>
              <p className="b2-meta">
                {r.period_start} – {r.period_end} · {r.status}
              </p>
              <h2>{r.report?.headline ?? "Report processing"}</h2>
              <p>
                {reps.data?.find((x) => x.id === r.rep_id)?.name ?? "Authorized representative"} ·{" "}
                {r.call_count} calls
              </p>
              {r.status === "completed" && r.report ? (
                <Go area="report" id={r.id}>
                  Read saved publication
                </Go>
              ) : r.status === "failed" ? (
                <p role="alert">{r.error_message ?? "Report generation failed."}</p>
              ) : (
                <p role="status">Generation is in progress.</p>
              )}
            </article>
          ))
        )}
        {q.hasNextPage && (
          <Action disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            Load more reports
          </Action>
        )}
      </QueryState>
      <Modal
        title="Generate a report"
        description="Create a new dated publication from saved evidence. Earlier reports are retained."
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
          Use fixed UTC source boundaries for aligned publications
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
        <Notice>
          Generation uses the existing UTC window. This is a rolling period, not a
          last-complete-calendar-week comparison.
        </Notice>
        {error && <p role="alert">{error}</p>}
        <Action
          disabled={
            !rep || busy || (aligned && (!sourceStart || !sourceEnd || sourceEnd <= sourceStart))
          }
          onClick={() => void create()}
        >
          {busy ? "Generating…" : "Generate new publication"}
        </Action>
      </Modal>
      <Modal
        title="Report scheduling and delivery"
        description="Actual saved schedules, channels and delivery status."
        open={schedules}
        onClose={() => setSchedules(false)}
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
          <StoredPublication row={q.data} org={c.organizationId} format={format} />
        ) : c.manager ? (
          <LiveTeamReportReader />
        ) : (
          <Empty title="The requested report snapshot is unavailable" />
        )}
      </QueryState>
    </>
  );
}
