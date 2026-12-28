import { SalesEvidence } from "./SalesEvidence";
import { useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { teamsQuery } from "@/lib/coaching/workspace";
import { coachingWrite, type SourceMeasurement } from "@/lib/bylda-v2/development-service";
import type { RepReportRow } from "@/lib/coaching/types";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Notice, Section } from "../primitives";
import { QueryState } from "./QueryState";
import { ReportArchiveRow } from "../ReportArchiveRow";
import { guideFor } from "../../../../supabase/functions/_shared/coaching/report-guidance";
import { StoredPublication } from "./StoredPublication";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
type TeamPublication = {
  id: string;
  title: string;
  version: number;
  periodStart: string;
  periodEnd: string;
  available: boolean;
  createdAt: string;
  roster: Array<{ id: string; name: string }>;
  missingRepIds: string[];
  callCount: number;
  alignedWindows: boolean;
  reports: RepReportRow[];
  behaviorSnapshot: Array<{
    behavior: string;
    label: string;
    definitionVersion: number;
    measurement: SourceMeasurement;
  }>;
  limitation: string;
};
export function LiveTeamReports() {
  const { service, go } = useWorkspace(),
    c = service.context!,
    teams = useQuery(teamsQuery(c.organizationId));
  const q = useInfiniteQuery({
    queryKey: ["v2-team-publications", c.organizationId, c.userId],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<TeamPublication[]> => {
      const { data, error } = await db
        .rpc("list_coaching_team_publications", { p_org: c.organizationId, p_offset: pageParam })
        .abortSignal(signal);
      if (error) throw error;
      return data;
    },
    getNextPageParam: (p, pages) => (p.length === 50 ? pages.length * 50 : undefined),
  });
  const [team, setTeam] = useState(""),
    [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const action = useRef({ id: crypto.randomUUID(), key: crypto.randomUUID() });
  async function publish() {
    setBusy(true);
    setError("");
    try {
      const saved = await coachingWrite<TeamPublication>(
        "publish_coaching_team_report",
        {
          p_org: c.organizationId,
          p_id: action.current.id,
          p_team: team,
          p_start: start,
          p_end: end,
          p_reviewed: reviewed,
          p_key: action.current.key,
        },
        c.organizationId,
        action.current.key,
      );
      action.current = { id: crypto.randomUUID(), key: crypto.randomUUID() };
      await q.refetch();
      go("report", "team", saved.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Team publication could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section title="Team reports">
      <Notice>
        Combine saved reports for the same dates. Check for missing reps before sharing.
      </Notice>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {!q.data?.pages.flat().length ? (
          <p className="b2-meta">No team reports saved.</p>
        ) : (
          q.data.pages.flat().map((r) => (
            <ReportArchiveRow
              key={r.id}
              title={r.title}
              start={r.periodStart}
              end={r.periodEnd}
              audience={`Team report`}
              calls={null}
              headline={r.title}
            >
              <Go area="report" view="team" id={r.id}>
                Read report
              </Go>
            </ReportArchiveRow>
          ))
        )}
        {q.hasNextPage && (
          <Action onClick={() => void q.fetchNextPage()}>Load more team publications</Action>
        )}
      </QueryState>
      <details>
        <summary>Combine rep reports</summary>
        <Field label="Authorized team">
          <select
            value={team}
            onChange={(e) => {
              setTeam(e.target.value);
              setReviewed(false);
            }}
          >
            <option value="">Choose a team</option>
            {teams.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Saved rep-report period start">
          <input
            type="date"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              setReviewed(false);
            }}
          />
        </Field>
        <Field label="Saved rep-report period end">
          <input
            type="date"
            value={end}
            onChange={(e) => {
              setEnd(e.target.value);
              setReviewed(false);
            }}
          />
        </Field>
        <label className="b2-checkbox">
          <input
            type="checkbox"
            checked={reviewed}
            onChange={(e) => setReviewed(e.target.checked)}
          />
          I reviewed the team, source period and missing-coverage limitations.
        </label>
        <Action
          disabled={busy || !reviewed || !team || !start || !end || end <= start}
          onClick={() => void publish()}
        >
          {busy ? "Compiling…" : "Save team report"}
        </Action>
        {error && <p role="alert">{error}</p>}
      </details>
    </Section>
  );
}
export function LiveTeamReportReader() {
  const { service, location } = useWorkspace(),
    c = service.context!;
  const q = useQuery({
    queryKey: ["v2-team-publication", c.organizationId, location.id, c.userId],
    queryFn: async ({ signal }): Promise<TeamPublication | null> => {
      const { data, error } = await db
        .rpc("coaching_team_publication", { p_org: c.organizationId, p_id: location.id })
        .abortSignal(signal);
      if (error) throw error;
      return data;
    },
  });
  const [format, setFormat] = useState("reader");
  return (
    <>
      <div className="b2-toolbar b2-no-print">
        <Go area="reports">Back to reports</Go>
        <select
          aria-label="Team publication presentation"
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
        {!q.data?.available ? (
          <Empty title="Team publication unavailable" />
        ) : (
          <article
            className={`b2-live-publication b2-team-reader b2-format-${format}`}
            data-team-publication-id={q.data.id}
          >
            <h1>{q.data.title}</h1>
            <p>
              {q.data.periodStart} – {q.data.periodEnd} · v{q.data.version} · published{" "}
              {q.data.createdAt}
            </p>
            <p>
              {q.data.callCount} distinct calls · {q.data.missingRepIds.length} members without a
              completed source report.
            </p>
            {format === "reader" && (
              <div className="b2-report-sales b2-no-print">
                <SalesEvidence report={q.data.id} />
              </div>
            )}
            <Notice>{q.data.limitation}</Notice>
            {!q.data.alignedWindows && (
              <Notice tone="warning">
                Source reports have differing or unavailable exact time boundaries. Combined
                behavior rates are unavailable.
              </Notice>
            )}
            <h2>Team coaching agenda</h2>
            <p>
              Review the examples below with each rep. Choose one skill to rehearse, then listen for
              it in the next five relevant exchanges.
            </p>
            {q.data.behaviorSnapshot.map((x) => {
              const guide = guideFor(x.behavior);
              const missed = x.measurement.eligible - x.measurement.observed;
              return (
                <section key={x.behavior}>
                  <h2>
                    {x.label} · definition v{x.definitionVersion}
                  </h2>
                  <p>
                    {x.measurement.observed}/{x.measurement.eligible} eligible selected events
                    across {x.measurement.calls} calls.{" "}
                    {x.measurement.rateAvailable
                      ? "The configured evidence minimum is met."
                      : "A comparable rate is unavailable."}
                  </p>
                  {guide && x.measurement.eligible > 0 && (
                    <p>
                      <strong>{missed > 0 ? "Discuss together" : "What to repeat"}</strong>{" "}
                      {missed > 0 ? guide.question : guide.action}
                    </p>
                  )}
                  <p>{x.measurement.limitation}</p>
                </section>
              );
            })}
            {q.data.reports.map((r) => (
              <section key={r.id}>
                <h2>
                  {q.data!.roster.find((x) => x.id === r.rep_id)?.name ??
                    "Authorized representative"}
                </h2>
                <StoredPublication row={r} org={c.organizationId} format={format} />
              </section>
            ))}
          </article>
        )}
      </QueryState>
    </>
  );
}
