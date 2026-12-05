import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Go, Notice, Section } from "../primitives";
import { IntelligenceNav } from "../Intelligence";
import { BehaviorIcon } from "../visualizations";
import { QueryState } from "./QueryState";
import { CanonicalPatterns } from "./PatternGroups";
import { canonicalExplorerQuery, type CanonicalExplorerRow } from "@/lib/bylda-v2/canonical";
import { behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { rate } from "@/lib/bylda-v2/objectives";

const frequency = (sample: CanonicalExplorerRow["current"] | undefined) => {
  const value = sample ? rate(sample) : null;
  return value === null ? "Not measured" : `${(value * 100).toFixed(1)}%`;
};
export function Change({ row }: { row: CanonicalExplorerRow }) {
  if (!row.comparable)
    return (
      <span
        className="b2-meta"
        title="Both disjoint periods need at least five opportunities across three calls, under the same rules and observed cohort."
      >
        —
      </span>
    );
  const delta =
    100 *
    (row.current.observed / row.current.eligible - row.previous.observed / row.previous.eligible);
  return (
    <span
      className="b2-count"
      data-direction={(row.behavior === "premature" ? -delta : delta) >= 0 ? "up" : "down"}
    >
      {delta > 0 ? "+" : ""}
      {delta.toFixed(1)}pp
    </span>
  );
}
export function RepSpread({ row }: { row: CanonicalExplorerRow }) {
  if (!row.spread.length) return <span className="b2-meta">No eligible reps</span>;
  return (
    <span
      className="b2-rep-spread"
      role="img"
      aria-label={row.spread
        .map((rep) => `${rep.name}: ${rep.observed}/${rep.eligible}`)
        .join("; ")}
    >
      <i aria-hidden="true" />
      {row.spread.map((rep) => (
        <b
          key={rep.rep_id}
          style={{ left: `${Math.max(2, Math.min(98, (100 * rep.observed) / rep.eligible))}%` }}
          title={`${rep.name}: ${rep.observed}/${rep.eligible} across ${rep.calls} calls`}
        />
      ))}
    </span>
  );
}
export function OutcomeSummary({ row }: { row: CanonicalExplorerRow }) {
  const known = row.outcomes.filter((x) => x.observed && x.outcome !== "Unknown"),
    total = known.reduce((sum, x) => sum + x.calls, 0);
  const common = [...known].sort(
    (a, b) => b.calls - a.calls || a.outcome.localeCompare(b.outcome),
  )[0];
  return (
    <span className="b2-outcome-summary">
      {common
        ? `${common.outcome.replace(/_/g, " ")} · ${common.calls}/${total} known call outcomes`
        : "Recorded outcomes unavailable"}
    </span>
  );
}
const guidance: Record<BehaviorKey, string> = {
  discovery: "Ask about the buyer’s needs and constraints before recommending a solution.",
  clarification: "Ask one clarifying question before answering an unresolved concern.",
  listening: "Reflect the buyer’s specific point, then check your understanding.",
  premature: "Clarify the underlying concern before pitching or advancing the conversation.",
  "next-step": "Agree an action, owner, and time with the buyer before closing.",
};
export function LiveBehavioral() {
  const { service, sourceFilter, location } = useWorkspace(),
    c = service.context!;
  const q = useQuery(
    canonicalExplorerQuery(c.organizationId, {
      days: sourceFilter?.days ?? 60,
      repId: c.manager ? sourceFilter?.repId : c.representativeId,
    }),
  );
  const [selected, setSelected] = useState<BehaviorKey>(
    (location.id as BehaviorKey) || "clarification",
  );
  const [investigate, setInvestigate] = useState(
    ["patterns", "evidence"].includes(location.view ?? ""),
  );
  useEffect(() => {
    if (location.id && location.id in behaviorLabels) setSelected(location.id as BehaviorKey);
  }, [location.id]);
  const rows = [...(q.data?.rows ?? [])].sort((a, b) => {
    const change = (r: CanonicalExplorerRow) =>
      r.comparable
        ? Math.abs(
            r.current.observed / r.current.eligible - r.previous.observed / r.previous.eligible,
          )
        : -1;
    return change(b) - change(a);
  });
  const current = rows.find((x) => x.behavior === selected) ?? rows[0];
  return (
    <>
      <IntelligenceNav />
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        <div className="b2-behavioral-layout">
          <div>
            <Section
              title="Behavioral landscape"
              meta="ordered by comparable change"
              action={
                <Go area="development" view="methodology">
                  Define custom behavior ›
                </Go>
              }
            >
              <div className="b2-table-scroll">
                <table className="b2-behavioral-table">
                  <thead>
                    <tr>
                      <th>Behavior</th>
                      <th>Occurrence</th>
                      <th>Change</th>
                      <th>Observations</th>
                      <th>Spread across reps</th>
                      <th>Outcome association</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.behavior} aria-selected={current?.behavior === row.behavior}>
                        <th>
                          <button
                            className="b2-behavior-label"
                            onClick={() => {
                              setSelected(row.behavior);
                              setInvestigate(false);
                            }}
                          >
                            <BehaviorIcon behavior={row.behavior} />
                            {behaviorLabels[row.behavior]}
                          </button>
                        </th>
                        <td data-label="Occurrence" className="b2-count">
                          {frequency(row.current)}
                        </td>
                        <td data-label="Change">
                          <Change row={row} />
                        </td>
                        <td data-label="Observations" className="b2-count">
                          {row.current.eligible
                            ? `${row.current.observed}/${row.current.eligible}`
                            : "—"}
                        </td>
                        <td data-label="Spread across reps">
                          <RepSpread row={row} />
                        </td>
                        <td data-label="Outcome association">
                          <OutcomeSummary row={row} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="b2-meta b2-chart-caption">
                Each dot = one representative. Counts = observed / eligible opportunities.
                Associations are recorded co-occurrence, not proof of cause.
              </p>
            </Section>
            <Section title="Recurring sequences" meta="retained conversation order">
              <div className="b2-observed-sequence">
                <span>Needs explored</span>
                <b>›</b>
                <span>Understanding checked</span>
                <b>›</b>
                <span>Next step confirmed</span>
                <strong className="b2-count">{q.data?.sequenceCalls ?? 0} calls</strong>
              </div>
              <p className="b2-meta">
                Observed in this order in the same source run. {q.data?.eligibleCalls ?? 0} calls
                have eligible canonical evidence out of {q.data?.totalCalls ?? 0} matching calls.
                Unanalyzed calls are excluded from rates.
              </p>
            </Section>
            {!rows.some((row) => row.current.eligible > 0) && (
              <Notice>
                No eligible canonical evidence in this window. Choose a longer source period or
                analyze a conversation.
              </Notice>
            )}
          </div>
          <aside className="b2-inspector b2-behavior-inspector" aria-label="Selected behavior">
            {current && (
              <>
                <h2 className="b2-behavior-label">
                  <BehaviorIcon behavior={current.behavior} />
                  {behaviorLabels[current.behavior]}
                </h2>
                <div className="b2-rate-headline">
                  {frequency(current.current)} <Change row={current} />
                </div>
                <p className="b2-meta">
                  {current.current.observed} of {current.current.eligible} relevant opportunities ·{" "}
                  {current.current.calls} calls
                </p>
                <h3>Interpretation</h3>
                <p>
                  {current.current.eligible
                    ? `${current.current.observed} verified occurrences across ${current.observedCalls} conversations. ${current.recurring ? "This meets the recurring-sample threshold." : "This remains a descriptive sample."}`
                    : "No verified eligibility is available for this behavior in the selected window."}
                </p>
                <h3>Evidence interpretation</h3>
                <p>
                  {current.examples[0]?.opportunity ??
                    "Inspect a conversation after canonical analysis completes."}
                </p>
                <h3>Evidence limitation</h3>
                <p className="b2-meta">
                  Previous disjoint period: {current.previous.observed}/{current.previous.eligible}{" "}
                  eligible opportunities across {current.previous.calls} calls.
                </p>
                <p>
                  {current.comparable
                    ? "The previous disjoint period has a sufficient sample and matching observed cohort. Changes remain descriptive."
                    : "Period change is unavailable without sufficient evidence under the same rule and observed cohort in both disjoint periods."}{" "}
                  More premature responses is not better.
                </p>
                <h3>What to test</h3>
                <p>{guidance[current.behavior]}</p>
                <h3>Recorded outcome co-occurrence</h3>
                {current.outcomes.length ? (
                  <div className="b2-outcome-breakdown">
                    {current.outcomes.map((outcome) => (
                      <p key={`${outcome.observed}:${outcome.outcome}`}>
                        <span>
                          {outcome.observed ? "Observed" : "Not observed"} ·{" "}
                          {outcome.outcome.replace(/_/g, " ")}
                        </span>
                        <b className="b2-count">{outcome.calls} calls</b>
                      </p>
                    ))}
                    <p className="b2-meta">
                      Distinct calls within each group; one call may contain both occurrences and
                      non-occurrences. Unknown outcomes are retained separately. This does not
                      measure causal impact.
                    </p>
                  </div>
                ) : (
                  <p className="b2-meta">No linked call outcomes in this sample.</p>
                )}
                <details className="b2-representative-metrics">
                  <summary>All representative metrics · {current.spread.length}</summary>
                  {current.spread.map((rep) => (
                    <p key={rep.rep_id}>
                      <span>{rep.name}</span>
                      <span className="b2-count">
                        {((100 * rep.observed) / rep.eligible).toFixed(1)}% · {rep.observed}/
                        {rep.eligible} · {rep.calls} calls
                      </span>
                    </p>
                  ))}
                </details>
                <button
                  className="b2-link"
                  disabled={!current.current.eligible}
                  onClick={() => setInvestigate((v) => !v)}
                >
                  Supporting conversations · {current.current.calls} ›
                </button>
                <div className="b2-actions">
                  <Go area="development" view="monitors">
                    Monitor
                  </Go>
                  <Go area="development" view="create">
                    Experiment
                  </Go>
                </div>
              </>
            )}
          </aside>
        </div>
        {investigate && current && <CanonicalPatterns initialBehavior={current.behavior} />}
      </QueryState>
      <div className="b2-metrics-footer">
        <span className="b2-meta">
          {q.data?.totalCalls ?? "—"} matching calls · {q.data?.ruleVersion ?? "canonical-v1"} ·
          last {sourceFilter?.days ?? 60} days
        </span>
        <Action onClick={() => void q.refetch()}>Refresh metrics</Action>
      </div>
    </>
  );
}
