import { Interpretation } from "@/components/app/coaching/Interpretation";
import { ReportCallBreakdown, ReportDialogue } from "@/components/app/coaching/ReportCallBreakdown";
import { readablePublication } from "@/lib/coaching/report-views";
import type { RepReport, RepReportRow, ReportCitation } from "@/lib/coaching/types";
import { reportCitationSeconds } from "@/lib/coaching/behavior";
import { callsSearchFromSource } from "@/lib/coaching/calls-search";
import { periodDate } from "@/lib/bylda-v2/format";
import { Rate } from "../insights";
import "./live-charts.css";

import {
  guideFor,
  reportGuidance,
} from "../../../../supabase/functions/_shared/coaching/report-guidance";
import {
  isBuyerRefusal,
  respectRefusal,
} from "../../../../supabase/functions/_shared/coaching/refusal";

// Older publications have no structured drill review. Supply prompts only,
// never substitute current analysis or infer new findings for the period.
function reviewPrompts(report: RepReport, citations: ReportCitation[]) {
  if (report.drill.check && report.drill.review_question)
    return { question: report.drill.review_question, check: report.drill.check };
  if (
    report.drill.line_to_practice === respectRefusal ||
    citations.some((c) => c.customer_text && isBuyerRefusal(c.customer_text))
  ) {
    return { question: "How did the rep respond when the buyer declined?", check: respectRefusal };
  }
  const guide =
    guideFor(report.focus_key) ??
    (/\b(next step|follow.up|book(?:ed|ing)?|appointment)\b/i.test(report.drill.focus)
      ? reportGuidance["next-step"]
      : undefined);
  return (
    guide ?? {
      question: "What did the buyer need? Compare both replies.",
      check: "Track the skill and buyer response over 5 chances.",
    }
  );
}

function coachingNote(pattern: RepReport["patterns"][number], focus?: string) {
  if (pattern.why_it_matters || pattern.cited.some((c) => c.why_it_matters)) return null;
  if (pattern.cited.some((c) => c.customer_text && isBuyerRefusal(c.customer_text)))
    return respectRefusal;
  if (/\b(next step|follow[- ]up|appointment)\b/i.test(pattern.title))
    return reportGuidance["next-step"].why;
  if (/\b(flat reply|buyer (?:was |stayed )?(?:still )?(?:open|engaged))\b/i.test(pattern.title))
    return "Pick one detail and ask how it affects the buyer’s decision.";
  return guideFor(focus)?.why;
}

export function ReportCallCount({ count }: { count: number }) {
  return `${count} ${count === 1 ? "call" : "calls"}`;
}

function PublicationDates({ row }: { row: RepReportRow }) {
  const zone = row.time_zone ?? "UTC";
  const window = row.window_start && row.window_end ? [row.window_start, row.window_end] : null;
  const period = [row.period_start, row.period_end];
  const range = period.map(periodDate).join(" – ");
  const format = (value: string, timeZone: string) =>
    new Date(value).toLocaleDateString(undefined, { timeZone });
  const matches = window?.every((date, i) => format(date, zone) === format(period[i], "UTC"));
  return (
    <>
      {" "}
      <p className="publication-dates">
        {range}
        {matches && " · " + zone} · <ReportCallCount count={row.call_count} /> · saved{" "}
        {new Date(row.completed_at ?? row.created_at).toLocaleDateString()}
      </p>
      {window && !matches && (
        <p>
          Source window: {window.map((d) => format(d, zone)).join(" – ")} · {zone}
        </p>
      )}
    </>
  );
}
export function StoredPublication({
  row,
  org,
  format,
}: {
  row: RepReportRow;
  org: string;
  format: string;
}) {
  const report = row.report;
  if (!readablePublication(report))
    return (
      <p role="alert">
        The stored publication format is unavailable. No replacement content was substituted.
      </p>
    );
  const citations = [...report.patterns.flatMap((p) => p.cited), ...(report.strength?.cited ?? [])];
  const callIds = [...new Set(citations.map((c) => c.call_id))];
  const prompts = reviewPrompts(report, citations);
  const measures = Array.isArray(report.measures)
    ? report.measures.filter(
        (m) =>
          m &&
          typeof m.label === "string" &&
          [m.eligible, m.observed, m.calls].every((n) => Number.isInteger(n) && n >= 0) &&
          m.observed <= m.eligible,
      )
    : [];
  function source(citation: ReportCitation) {
    const canonical = citation.canonical_source;
    if (canonical)
      return (
        "/app/v2?" +
        new URLSearchParams({
          area: "call",
          id: citation.call_id,
          view: "canonical:" + canonical.run_id + ":" + canonical.turn_id,
        })
      );
    const target = {
      organizationId: org,
      repId: row.rep_id,
      callId: citation.call_id,
      startSeconds: reportCitationSeconds(citation),
      source: citation.behavior_source
        ? {
            kind: "behavior" as const,
            runId: citation.behavior_source.run_id,
            turnId: citation.behavior_source.turn_id,
            eventId: citation.behavior_source.event_id,
          }
        : { kind: "report" as const, reportId: row.id, exchangeIndex: citation.exchange_index },
    };
    const params = Object.entries(callsSearchFromSource(target))
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]);
    return `/app/crm/calls?${new URLSearchParams(params)}`;
  }
  const seen = new Set<string>();
  function evidence(x: ReportCitation, index: number) {
    const href = source(x);
    const repeat = seen.has(href);
    seen.add(href);
    return (
      <div className="b2-report-exchange" key={index}>
        <a className="b2-link" href={href}>
          Open exchange · Call {callIds.indexOf(x.call_id) + 1}
          {x.at && " · " + x.at}
        </a>
        {!repeat && (
          <>
            {x.reason ? <Interpretation text={x.reason} /> : x.situation && <p>{x.situation}</p>}
            <ReportDialogue citation={x} />
          </>
        )}
        {x.why_it_matters && (
          <p>
            <strong>Why it matters</strong> {x.why_it_matters}
          </p>
        )}
        {x.what_to_say_instead && (
          <p>
            <strong>Try saying</strong> {x.what_to_say_instead}
          </p>
        )}
      </div>
    );
  }
  return (
    <article
      className={`b2-publication b2-live-publication b2-publication-${format}`}
      data-report-id={row.id}
      id={`publication-${row.id}`}
    >
      <header className="b2-publication-header">
        <strong>Bylda</strong>
        <span>Coaching report</span>
      </header>
      <PublicationDates row={row} />
      <div className="b2-publication-title">
        <h1 className="b2-editorial b2-publication-headline">{report.headline}</h1>
        {report.recheck && <p>{report.recheck}</p>}
        {report.since_last?.limitation && <p>{report.since_last.limitation}</p>}
        {row.call_count < 3 && !report.since_last?.limitation && <p>Too few calls for a trend.</p>}
      </div>
      {measures.length > 0 && (
        <section className="b2-report-chapter" id={"publication-" + row.id + "-coverage"}>
          <h2>Skills across calls</h2>
          {report.coverage_note && <p>{report.coverage_note}</p>}
          <table className="b2-report-measures">
            <thead>
              <tr>
                <th>Skill</th>
                <th>Observed</th>
                <th>Calls</th>
                <th>Rate</th>
              </tr>
            </thead>
            <tbody>
              {measures.map((m) => (
                <tr key={m.key}>
                  <th scope="row">{m.label}</th>
                  <td>{m.eligible ? m.observed + " of " + m.eligible : "No chances"}</td>
                  <td>{m.calls}</td>
                  <td data-behavior={m.key}>
                    {m.adequate && m.eligible >= 15 && m.calls >= 3 ? <Rate value={m} /> : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="b2-report-note">
            Rates require 15 chances across 3 calls per skill.{" "}
            {measures.some((m) => m.eligible === 0) && "“No chances” doesn’t count as a miss."}
          </p>
        </section>
      )}
      {report.patterns.map((p, i) => {
        const note = coachingNote(p, report.focus_key);
        return (
          <section
            className="b2-report-chapter"
            key={i}
            id={"publication-" + row.id + "-pattern-" + i}
          >
            <h2>{p.title}</h2>
            <p>{p.what_happened}</p>
            {p.why_it_matters && (
              <p>
                <strong>Why it matters</strong> {p.why_it_matters}
              </p>
            )}
            {note && (
              <p>
                <strong>Coaching note</strong> {note}
              </p>
            )}
            {p.cited.map(evidence)}
            {p.say_instead && (
              <p className="b2-report-action">
                <strong>Try this instead</strong> {p.say_instead}
              </p>
            )}
          </section>
        );
      })}
      {report.strength && (
        <section className="b2-report-chapter" id={"publication-" + row.id + "-strength"}>
          <h2>{report.strength.title}</h2>
          <p>{report.strength.what_happened}</p>
          {report.strength.cited.map(evidence)}
        </section>
      )}
      <section className="b2-report-chapter" id={"publication-" + row.id + "-focus"}>
        <h2>Practice this week</h2>
        <p>
          <strong>{report.drill.focus}</strong>
        </p>
        <p className="b2-report-action">{report.drill.line_to_practice}</p>
        <p>{prompts.question}</p>
        <p>{prompts.check}</p>
      </section>
      {!!report.call_reviews?.length && (
        <section className="b2-report-chapter" id={"publication-" + row.id + "-calls"}>
          <h2>Call by call</h2>
          <ReportCallBreakdown
            report={report}
            total={row.call_count}
            expand={format !== "reader"}
          />
        </section>
      )}
      <footer>
        <p>Speaker labels and times are estimates.</p>
      </footer>
    </article>
  );
}
