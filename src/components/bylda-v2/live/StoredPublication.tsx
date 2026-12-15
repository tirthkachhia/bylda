import type { RepReportRow, ReportCitation } from "@/lib/coaching/types";
import { reportCitationSeconds } from "@/lib/coaching/behavior";
import { callsSearchFromSource } from "@/lib/coaching/calls-search";

function validCitation(c: ReportCitation) {
  return (
    !!c &&
    typeof c.call_id === "string" &&
    c.call_id.length > 0 &&
    Number.isInteger(c.exchange_index) &&
    typeof c.rep_text === "string" &&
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
  const unique = [
    ...new Map(
      citations.map((x) => [
        `${x.call_id}:${x.canonical_source?.event_id ?? x.behavior_source?.run_id ?? row.id}:${x.behavior_source?.turn_id ?? x.exchange_index}`,
        x,
      ]),
    ).values(),
  ];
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
        {row.period_start} – {row.period_end} · {row.call_count} calls · saved{" "}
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
        <p>
          {row.period_start} – {row.period_end} · saved publication
        </p>
      </div>
      {report.recheck && <p>{report.recheck}</p>}
      {report.patterns.map((p, i) => (
        <section className="b2-report-chapter" key={i} id={`publication-${row.id}-pattern-${i}`}>
          <h2>{p.title}</h2>
          <p>{p.what_happened}</p>
          {p.say_instead && <p>Practice: {p.say_instead}</p>}
          {p.cited.map((x, n) => (
            <p key={n}>
              <a className="b2-link" href={source(x)}>
                Play clip {n + 1} · {x.at}
              </a>
            </p>
          ))}
        </section>
      ))}
      {report.strength && (
        <section className="b2-report-chapter">
          <h2>{report.strength.title}</h2>
          <p>{report.strength.what_happened}</p>
        </section>
      )}
      <section className="b2-report-chapter" id={`publication-${row.id}-focus`}>
        <h2>Practice this week</h2>
        <p>{report.drill.focus}</p>
        <p>{report.drill.line_to_practice}</p>
      </section>
      {unique.length > 0 && (
        <section className="b2-report-chapter">
          <h2>Source evidence</h2>
          {unique.map((x, i) => (
            <blockquote key={i}>
              <p>{x.rep_text}</p>
              {x.customer_text && <p>Buyer: {x.customer_text}</p>}
              <a className="b2-link" href={source(x)}>
                Open exchange
              </a>
            </blockquote>
          ))}
        </section>
      )}
      <footer>
        <p>These counts describe the calls reviewed. Speaker labels and times are estimates.</p>
      </footer>
    </article>
  );
}
