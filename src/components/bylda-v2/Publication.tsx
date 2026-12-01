import { behaviorLabels, type ReportSnapshot } from "@/lib/bylda-v2/types";
import { useWorkspace } from "./context";
import { Go, Notice } from "./primitives";
import { EvidenceTimeline, FingerprintView, ObservationStrip, Position } from "./visualizations";

function Masthead({
  report,
  continuation = false,
}: {
  report: ReportSnapshot;
  continuation?: boolean;
}) {
  return (
    <header className="b2-publication-header">
      <strong>Bylda</strong>
      <span className="b2-meta">
        {continuation
          ? `${report.audience ?? ""} / ${report.period.label}`
          : (report.series ?? "BEHAVIORAL INTELLIGENCE")}
      </span>
    </header>
  );
}
function Title({ report }: { report: ReportSnapshot }) {
  return (
    <div className="b2-publication-title">
      <p className="b2-meta">BEHAVIORAL INTELLIGENCE REPORT</p>
      <h1>{report.title}</h1>
      <h2>{report.audience ?? "Authorized publication"}</h2>
      <p>
        {report.period.label} · {report.cadence ?? "dated"} · illustrative
      </p>
      {report.coverageLine && <p className="b2-meta">{report.coverageLine}</p>}
    </div>
  );
}
function Executive({ report, email = false }: { report: ReportSnapshot; email?: boolean }) {
  const measured = Object.values(report.fingerprint).some(Boolean);
  return (
    <section id="report-executive">
      <p className="b2-meta">{email ? "THIS WEEK’S FINDING" : "EXECUTIVE INTELLIGENCE"}</p>
      <h2 className="b2-editorial b2-publication-headline">{report.headline}</h2>
      <div className={measured ? "b2-executive-figure" : ""}>
        <div>
          <p>{email ? (report.emailSummary ?? report.introduction) : report.introduction}</p>
          {report.executiveNote && !email && <p>{report.executiveNote}</p>}
        </div>
        {measured ? (
          <FingerprintView values={report.fingerprint} />
        ) : (
          <Notice>No behavioral figures are available for this reporting period.</Notice>
        )}
      </div>
    </section>
  );
}
function Chapter({
  report,
  chapter,
  index,
}: {
  report: ReportSnapshot;
  chapter: ReportSnapshot["chapters"][number];
  index: number;
}) {
  const { data, go } = useWorkspace();
  const evidence = data.conversations
    .flatMap((c) => c.evidence)
    .filter((e) => report.evidenceIds.includes(e.id));
  return (
    <section className="b2-report-chapter" id={`chapter-${chapter.id}`}>
      <p className="b2-meta">CHAPTER 0{index + 1}</p>
      <h2>{chapter.title}</h2>
      <p>{chapter.body}</p>
      {chapter.id === "profile" &&
        (["discovery", "clarification", "next-step"] as const).map((key) => (
          <div className="b2-list-row" key={key}>
            <span>{behaviorLabels[key]}</span>
            <ObservationStrip value={report.fingerprint[key]} behavior={key} />
          </div>
        ))}
      {chapter.id === "conversations" && (
        <>
          <EvidenceTimeline
            evidence={evidence}
            onSelect={(seconds) => go("call", `moment-${seconds}`, "acme")}
          />
          {evidence.map((e) => (
            <button
              key={e.id}
              className="b2-evidence-reference"
              onClick={() => go("call", `moment-${e.start}`, e.conversationId)}
            >
              {e.summary} ›
            </button>
          ))}
          <Notice>
            Summarized event evidence. Order is not causation. Source recordings are not linked.
          </Notice>
        </>
      )}
      {chapter.id === "progression" && report.scope === "personal" && (
        <div className="b2-period-comparison">
          <p>CLARIFICATION BEFORE RESPONSE</p>
          <div className="b2-list-row">
            <span>30-day record</span>
            <Position
              value={
                data.people.find((p) => p.id === report.ownerId)?.fingerprint.clarification ?? null
              }
            />
          </div>
          <div className="b2-list-row">
            <span>This week</span>
            <Position value={report.fingerprint.clarification} />
          </div>
          <Notice>
            The weekly period is contained in the 30-day window. No before/after trend is inferred.
          </Notice>
        </div>
      )}
      {chapter.id === "focus" && report.scope === "personal" && (
        <blockquote className="b2-report-quotation">
          <p className="b2-meta">SUGGESTED LANGUAGE · NOT A TRANSCRIPT QUOTE</p>“What would need to
          be clearer before this felt like a decision you could make?”
        </blockquote>
      )}
    </section>
  );
}
function Limits({ report }: { report: ReportSnapshot }) {
  return (
    <footer id="report-limitations">
      <strong>Coverage and limits</strong>
      {report.limitations.map((l) => (
        <p key={l}>{l}</p>
      ))}
      <p className="b2-meta">
        SNAPSHOT {report.id} / v{report.version}
      </p>
    </footer>
  );
}
export function Publication({
  report,
  format,
  summary = false,
}: {
  report: ReportSnapshot;
  format: "reader" | "email" | "print";
  summary?: boolean;
}) {
  const groups = report.printChapterGroups;
  if (format === "print" && groups)
    return (
      <div
        className="b2-publication b2-print-publication"
        aria-label="Paginated behavioral intelligence publication"
      >
        {groups.map((ids, page) => (
          <article
            className="b2-print-sheet"
            key={page}
            aria-label={`Publication page ${page + 1} of ${groups.length}`}
          >
            <Masthead report={report} continuation={page > 0} />
            {page === 0 && (
              <>
                <Title report={report} />
                <Executive report={report} />
              </>
            )}
            {ids.map((id) => {
              const index = report.chapters.findIndex((c) => c.id === id);
              return (
                index >= 0 && (
                  <Chapter
                    key={id}
                    report={report}
                    chapter={report.chapters[index]}
                    index={index}
                  />
                )
              );
            })}
            {page === groups.length - 1 && <Limits report={report} />}
            <div className="b2-pagination">
              <span>BYLDA · BEHAVIORAL INTELLIGENCE · ILLUSTRATIVE</span>
              <span>
                {page + 1} / {groups.length}
              </span>
            </div>
          </article>
        ))}
      </div>
    );
  return (
    <article
      className={`b2-publication ${format === "email" ? "b2-email-publication" : ""}`}
      aria-label={
        format === "email" ? "Email briefing preview" : "Behavioral intelligence publication"
      }
    >
      <Masthead report={report} />
      {format === "email" ? (
        <>
          <p className="b2-meta b2-email-series">{report.series}</p>
          <h1>
            {report.scope === "personal"
              ? "Your weekly behavioral intelligence"
              : "Your weekly leadership intelligence"}
          </h1>
          <p className="b2-meta">
            {report.audience} ·{" "}
            {report.calls !== null ? `${report.calls} analyzed calls` : report.coverageLine}
          </p>
        </>
      ) : (
        <Title report={report} />
      )}
      <Executive report={report} email={format === "email"} />
      {format === "email" ? (
        <section className="b2-report-chapter">
          <p className="b2-meta">
            {report.scope === "personal" ? "YOUR FOCUS THIS WEEK" : "NEXT STEP"}
          </p>
          <h2>
            {report.scope === "personal"
              ? "Clarify before answering."
              : "Review the weekly publication."}
          </h2>
          <p>
            {report.emailFocus ??
              "Review the dated report and its source limitations before acting."}
          </p>
          <Go area="report" id={report.id}>
            Read full report
          </Go>
        </section>
      ) : (
        report.chapters
          .filter((c) => !summary || c.id === "development")
          .map((chapter) => (
            <Chapter
              key={chapter.id}
              report={report}
              chapter={chapter}
              index={report.chapters.indexOf(chapter)}
            />
          ))
      )}
      <Limits report={report} />
    </article>
  );
}
