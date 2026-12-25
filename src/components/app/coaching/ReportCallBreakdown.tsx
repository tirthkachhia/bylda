import { Interpretation } from "@/components/app/coaching/Interpretation";
import type { RepReport, ReportCitation } from "@/lib/coaching/types";
import "./report-call-breakdown.css";

export function ReportDialogue({ citation: x }: { citation: ReportCitation }) {
  const buyer = x.customer_text && (
    <p>
      <strong>Buyer</strong> {x.customer_text}
    </p>
  );
  return (
    <blockquote>
      {x.buyer_first && buyer}
      <p>
        <strong>Rep</strong> {x.rep_text}
      </p>
      {!x.buyer_first && buyer}
      {x.buyer_reply && (
        <p>
          <strong>Buyer response</strong> {x.buyer_reply}
        </p>
      )}
    </blockquote>
  );
}

export function ReportCallBreakdown({
  report,
  total,
  expand = false,
}: {
  report: RepReport;
  total: number;
  expand?: boolean;
}) {
  const calls = report.call_reviews;
  if (!calls?.length) return null;
  return (
    <div className="report-call-breakdown">
      <p>
        {calls.length < total ? "Showing " + calls.length + " of " + total + " calls. " : ""}Counts
        show how often the rep used each skill when it applied. Each row includes one example.
      </p>
      {calls.map((call, i) => {
        const date = Date.parse(call.occurred_at ?? "");
        return (
          <section key={call.call_id}>
            <h3>
              Call {i + 1}{" "}
              {Number.isFinite(date) && (
                <time>
                  {" "}
                  ·{" "}
                  {new Date(date).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "UTC",
                  })}{" "}
                  UTC
                </time>
              )}
            </h3>
            {call.skills.map((skill, index) => {
              const x = skill.example;
              const link =
                "/app/v2?" +
                new URLSearchParams({
                  area: "call",
                  id: call.call_id,
                  view:
                    "canonical:" + x.canonical_source!.run_id + ":" + x.canonical_source!.turn_id,
                });
              return (
                <details key={skill.label} open={expand || (i === 0 && index === 0)}>
                  <summary>
                    <strong>{skill.label}</strong> · {skill.observed} of {skill.eligible}
                    {x.situation && <span>{x.situation}</span>}
                  </summary>
                  <div className="report-call-body">
                    <a href={link}>Open exchange · {x.at}</a>
                    <Interpretation text={x.reason ?? x.situation} />
                    <p>
                      <strong>
                        {skill.example_observed ? "What worked" : "What was missed"}
                      </strong>{" "}
                    </p>
                    <ReportDialogue citation={x} />
                    <p>
                      <strong>Suggested wording</strong> {skill.practice}
                    </p>
                  </div>
                </details>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
