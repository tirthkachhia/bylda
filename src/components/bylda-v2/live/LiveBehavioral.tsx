import { SalesEvidence } from "./SalesEvidence";
import { Rate } from "../insights";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isAskUuid } from "../../../../supabase/functions/_shared/coaching/ask-context";
import { useWorkspace } from "../context";
import { IntelligenceNav } from "../Intelligence";
import { BehaviorIcon } from "../visualizations";
import { Go, Section, Action } from "../primitives";
import { canonicalExplorerQuery } from "@/lib/bylda-v2/canonical";
import { behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { core, counts, ranked, comparable, guidance } from "@/lib/bylda-v2/coaching";
import { QueryState } from "./QueryState";
import { BehaviorTrend } from "./BehaviorTrend";
import { MeasuredFingerprint } from "./MeasuredFingerprint";

export function LiveBehavioral() {
  const { location, service, sourceFilter } = useWorkspace(),
    c = service.context!;
  return (
    <>
      <header className="studio-page-title">
        <div>
          <h1>Behavioral intelligence</h1>
          <p>Observed behaviors across your selected period.</p>
        </div>
      </header>
      <IntelligenceNav />
      <BehaviorTable
        initialTrends={location.view === "trends"}
        repId={
          c.manager
            ? isAskUuid(location.id)
              ? location.id
              : sourceFilter?.repId
            : c.representativeId
        }
      />
    </>
  );
}
export function BehaviorTable({
  repId,
  compact = false,
  days: requestedDays,
  initialTrends = false,
}: {
  repId?: string | null;
  compact?: boolean;
  days?: number;
  initialTrends?: boolean;
}) {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!;
  const days = requestedDays ?? sourceFilter?.days ?? 60;
  const q = useQuery({
    ...canonicalExplorerQuery(c.organizationId, { days, repId }),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  const rows = ranked(q.data?.rows);
  const [choice, setChoice] = useState<BehaviorKey>();
  const [trends, setTrends] = useState(initialTrends);
  const selected = rows.find((row) => row.behavior === choice) ?? rows[0];
  const guide = selected && guidance[selected.behavior as keyof typeof guidance];
  const openCalls = (behavior: string) =>
    go("calls", undefined, undefined, { repId: repId ?? undefined, behavior });
  const spread = c.manager && !repId;
  const hasChange = rows.some(comparable);
  const example = selected?.examples[0];
  if (compact)
    return (
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        <div className="b2-comparison-fingerprint">
          <MeasuredFingerprint rows={rows} />
        </div>
        {core.map((behavior) => {
          const current = rows.find((row) => row.behavior === behavior)?.current;
          return (
            <button
              className="b2-compare-measure"
              key={behavior}
              disabled={!current?.eligible}
              onClick={() => openCalls(behavior)}
            >
              <BehaviorIcon behavior={behavior} />
              <span>{behaviorLabels[behavior]}</span>
              <strong>{current ? counts(current) : "Not measured"}</strong>
            </button>
          );
        })}
      </QueryState>
    );
  return (
    <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
      <SalesEvidence rep={repId} days={days} behavior={selected?.behavior} />
      <div className="b2-explorer">
        <div>
          <Section
            title="Behavioral landscape"
            meta="Success rate · lowest first"
            action={
              <div className="b2-actions">
                <Action aria-expanded={trends} onClick={() => setTrends(!trends)}>
                  Weekly rates
                </Action>
                {spread && <Go area="people">By rep</Go>}
              </div>
            }
          >
            {trends && q.data && (
              <BehaviorTrend
                org={c.organizationId}
                repId={repId}
                until={q.data.period.end}
                days={days}
                behavior={selected?.behavior ?? "clarification"}
                onBehavior={setChoice}
              />
            )}
            <div className="b2-behavior-table" role="table" aria-label="Behavioral landscape">
              <div className="b2-behavior-head b2-meta" role="row">
                {[
                  "Behavior",
                  "Done",
                  "Calls",
                  ...(hasChange ? ["Previous"] : []),
                  ...(spread ? ["By rep"] : []),
                ].map((name) => (
                  <span role="columnheader" key={name}>
                    {name}
                  </span>
                ))}
              </div>
              {rows.map((row) => {
                const current = row.current;
                return (
                  <div
                    key={row.behavior}
                    data-selected={selected === row}
                    className="b2-review-row"
                    role="row"
                    onClick={() => setChoice(row.behavior)}
                  >
                    <div role="cell">
                      <button
                        className="b2-behavior-choice"
                        aria-pressed={selected === row}
                        onClick={() => setChoice(row.behavior)}
                      >
                        <BehaviorIcon behavior={row.behavior} />
                        {behaviorLabels[row.behavior]}
                      </button>
                    </div>
                    <div role="cell" data-label="Done">
                      <button
                        disabled={!current.eligible}
                        className="b2-link"
                        data-behavior={row.behavior}
                        onClick={(e) => {
                          e.stopPropagation();
                          openCalls(row.behavior);
                        }}
                      >
                        <Rate value={current} />
                        <small>{counts(current)}</small>
                      </button>
                    </div>
                    <span role="cell" data-label="Calls">
                      {current.calls}
                    </span>
                    {hasChange && (
                      <span role="cell" data-label="Previous">
                        {comparable(row) ? (
                          <>
                            <Rate value={row.previous} />
                            <small>{counts(row.previous)}</small>
                          </>
                        ) : (
                          "—"
                        )}
                      </span>
                    )}
                    {spread && (
                      <div role="cell" data-label="By rep">
                        <div className="b2-rep-spread">
                          {row.spread
                            .filter((r) => r.eligible)
                            .map((r) => (
                              <button
                                key={r.rep_id}
                                title={r.name + " · " + counts(r)}
                                aria-label={
                                  r.name + " · " + behaviorLabels[row.behavior] + " · " + counts(r)
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  go("people", "dossier", r.rep_id, { repId: r.rep_id });
                                }}
                              >
                                {r.name} {Math.round((100 * r.observed) / r.eligible)}%
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="b2-meta">
              One call can include several chances. Changes need the same reps and at least 15
              chances across 3 calls in each period.
            </p>
            {!rows.length && <p>No behaviors measured in the last {days} days.</p>}
          </Section>
          {spread && selected && selected.spread.length > 0 && (
            <Section title="By representative" meta={behaviorLabels[selected.behavior]}>
              {selected.spread.map((r) => (
                <button
                  key={r.rep_id}
                  className="b2-ratio-row"
                  data-behavior={selected.behavior}
                  onClick={() =>
                    go("calls", undefined, undefined, {
                      behavior: selected.behavior,
                      repId: r.rep_id,
                    })
                  }
                >
                  <span>{r.name}</span>
                  <span className="b2-ratio-track">
                    <span
                      style={{ width: (r.eligible ? (100 * r.observed) / r.eligible : 0) + "%" }}
                    />
                  </span>
                  <span>
                    {counts(r)} · {r.calls} {r.calls === 1 ? "call" : "calls"}
                  </span>
                </button>
              ))}
            </Section>
          )}
          {!!q.data?.eligibleCalls && (
            <Section title="Recurring sequences" meta={"Last " + days + " days"}>
              <div className="b2-sequence">
                <span>Needs explored</span> → <span>Understanding checked</span> →{" "}
                <span>Next step confirmed</span>
                <strong>
                  {q.data.sequenceCalls} of {q.data.eligibleCalls} calls
                </strong>
              </div>
              <p className="b2-meta">
                Calls with all three behaviors in this order, out of calls with a measured
                opportunity.
              </p>
            </Section>
          )}
        </div>
        {selected && guide && (
          <aside className="b2-audit-panel" aria-live="polite">
            <h2>
              <BehaviorIcon behavior={selected.behavior} /> {behaviorLabels[selected.behavior]}
            </h2>
            <div className="b2-big-measure">{counts(selected.current)}</div>
            <p className="b2-meta">
              Last {days} days · {selected.current.calls}{" "}
              {selected.current.calls === 1 ? "call" : "calls"}
            </p>
            <h3>What we checked</h3>
            <p>{guide.question}</p>
            {selected.current.eligible > 0 && (
              <>
                <h3>What happened</h3>
                <p>
                  {selected.current.eligible - selected.current.observed} missed out of{" "}
                  {selected.current.eligible} opportunities.
                </p>
                {!selected.current.sampleAdequate && (
                  <p className="b2-secondary">This sample is too small to establish a trend.</p>
                )}
                <h3>What to test</h3>
                <p>{guide.action}</p>
                <p className="b2-secondary">{guide.check}</p>
                <div className="b2-actions">
                  <button className="b2-link" onClick={() => openCalls(selected.behavior)}>
                    Supporting calls · {selected.current.calls} ›
                  </button>
                  {example && (
                    <button
                      className="b2-link"
                      onClick={() =>
                        go(
                          "call",
                          "canonical:" + example.run_id + ":" + example.anchor,
                          example.id,
                          { behavior: selected.behavior, repId: repId ?? undefined },
                        )
                      }
                    >
                      See an example ›
                    </button>
                  )}
                </div>
                <div className="b2-actions">
                  {c.manager && (
                    <Action onClick={() => go("development", "monitors")}>Monitors</Action>
                  )}
                  <Action
                    primary
                    onClick={() =>
                      go("development", "create:" + selected.behavior, repId ?? undefined)
                    }
                  >
                    Plan coaching
                  </Action>
                </div>
              </>
            )}
          </aside>
        )}
      </div>
    </QueryState>
  );
}
