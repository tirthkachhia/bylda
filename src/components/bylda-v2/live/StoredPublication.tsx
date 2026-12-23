import type { RepReport, RepReportRow, ReportCitation } from "@/lib/coaching/types";
import { reportCitationSeconds } from "@/lib/coaching/behavior";
import { callsSearchFromSource } from "@/lib/coaching/calls-search";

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
      question:
        "Pause before the rep’s response. What did the buyer need at that moment? Rehearse the suggested line and compare it with the original.",
      check:
        "Mark each of the next 5 times this situation comes up. Record whether you used the skill and what the buyer said next.",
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
    return "When a buyer volunteers a detail, a short acknowledgment can end the thread. Pick one detail and ask how it affects their decision.";
  return guideFor(focus)?.why;
}

export function ReportCallCount({ count }: { count: number }) {
  return `${count} ${count === 1 ? "call" : "calls"}`;
}

function validCitation(c: ReportCitation) {
  return (
    !!c &&
    typeof c.call_id === "string" &&
    c.call_id.length > 0 &&
    Number.isInteger(c.exchange_index) &&
    typeof c.rep_text === "string" &&
    [c.at, c.situation, c.why_it_matters, c.what_to_say_instead].every(
      (v) => v == null || typeof v === "string",
    ) &&
    (c.customer_text == null || typeof c.customer_text === "string") &&
    (!c.canonical_source ||
      (typeof c.canonical_source.run_id === "string" &&
        typeof c.canonical_source.event_id === "string" &&
        Number.isInteger(c.canonical_source.turn_id) &&
        c.canonical_source.turn_id >= 0)) &&
    (!c.behavior_source ||
      (typeof c.behavior_source.run_id === "string" &&
        typeof c.behavior_source.event_id === "string" &&
        Number.isInteger(c.behavior_source.turn_id) &&
        c.behavior_source.turn_id >= 0))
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
  const report = row.report!;
  if (
    !report ||
    typeof report.headline !== "string" ||
    !Array.isArray(report.patterns) ||
    !report.drill ||
    typeof report.drill.focus !== "string" ||
    typeof report.drill.line_to_practice !== "string" ||
    report.patterns.some(
      (p) =>
        !p ||
        typeof p.title !== "string" ||
        typeof p.what_happened !== "string" ||
        !Array.isArray(p.cited) ||
        !p.cited.every(validCitation),
    ) ||
    (report.strength &&
      (typeof report.strength.title !== "string" ||
        typeof report.strength.what_happened !== "string" ||
        !Array.isArray(report.strength.cited) ||
        !report.strength.cited.every(validCitation)))
  )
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
    const buyer = x.customer_text && (
      <p>
        <strong>Buyer</strong> {x.customer_text}
      </p>
    );

    return (
      <div className="b2-report-exchange" key={index}>
        <a className="b2-link" href={href}>
          Open exchange · Call {callIds.indexOf(x.call_id) + 1}
          {x.at && " · " + x.at}
        </a>
        {!repeat && (
          <>
            {x.situation && <p>{x.situation}</p>}
            <blockquote>
              {x.buyer_first && buyer}
              <p>
                <strong>Rep</strong> {x.rep_text}
              </p>
              {!x.buyer_first && buyer}
            </blockquote>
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
      <p>
        {row.period_start} – {row.period_end} · <ReportCallCount count={row.call_count} /> · saved{" "}
        {new Date(row.completed_at ?? row.created_at).toLocaleDateString()}
      </p>
      {row.window_start && row.window_end && (
        <p>
          Source window:{" "}
          {new Date(row.window_start).toLocaleDateString(undefined, {
            timeZone: row.time_zone ?? "UTC",
          })}{" "}
          –{" "}
          {new Date(row.window_end).toLocaleDateString(undefined, {
            timeZone: row.time_zone ?? "UTC",
          })}{" "}
          · {row.time_zone ?? "UTC"}
        </p>
      )}
      <div className="b2-publication-title">
        <p className="b2-meta">BEHAVIORAL INTELLIGENCE REPORT</p>
        <h1 className="b2-editorial b2-publication-headline">{report.headline}</h1>
        {report.recheck && <p>{report.recheck}</p>}
        {report.since_last?.limitation && <p>{report.since_last.limitation}</p>}
        {row.call_count < 3 && !report.since_last?.limitation && (
          <p>
            Use these examples for practice. This period has too few calls to establish a trend.
          </p>
        )}
      </div>
      {measures.length > 0 && (
        <section className="b2-report-chapter" id={"publication-" + row.id + "-coverage"}>
          <h2>Skills across calls</h2>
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
                  <td>
                    {m.adequate && m.eligible >= 15 && m.calls >= 3
                      ? Math.round((100 * m.observed) / m.eligible) + "%"
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="b2-report-note">
            Each count uses only opportunities for that skill. Rates require at least 15
            opportunities across 3 calls.{" "}
            {measures.some((m) => m.eligible === 0) &&
              "“No chances” means the calls lacked a verified opportunity to assess that skill. It does not count as a miss."}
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
        <p>
          <strong>Discuss together</strong> {prompts.question}
        </p>
        <p>
          <strong>Check progress</strong> {prompts.check}
        </p>
      </section>
      <footer>
        <p>These counts describe the calls reviewed. Speaker labels and times are estimates.</p>
      </footer>
    </article>
  );
}
