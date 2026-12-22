import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isAskUuid } from "../../../../supabase/functions/_shared/coaching/ask-context";
import { useWorkspace } from "../context";
import { IntelligenceNav } from "../Intelligence";
import { BehaviorIcon } from "../visualizations";
import { Go, Section, Action } from "../primitives";
import { objectionReportQuery } from "@/lib/bylda-v2/objections";
import { canonicalExplorerQuery } from "@/lib/bylda-v2/canonical";
import { behaviorLabels } from "@/lib/bylda-v2/types";
import { core, counts, ranked, comparable, guidance } from "@/lib/bylda-v2/coaching";
import { QueryState } from "./QueryState";

export function LiveBehavioral() {
  const { location, service, sourceFilter } = useWorkspace(),
    c = service.context!;
  return (
    <>
      <IntelligenceNav />
      <BehaviorTable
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
}: {
  repId?: string | null;
  compact?: boolean;
}) {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!;
  const q = useQuery(
    canonicalExplorerQuery(c.organizationId, { days: sourceFilter?.days ?? 60, repId }),
  );
  const rows = ranked(q.data?.rows);
  const [choice, setChoice] = useState<string>();
  const selected = rows.find((row) => row.behavior === choice) ?? rows[0];
  const guide = selected && guidance[selected.behavior as keyof typeof guidance];
  const openCalls = (behavior: string) =>
    go("calls", undefined, undefined, { repId: repId ?? undefined, behavior });
  const spread = c.manager && !repId;
  const hasChange = rows.some(comparable);
  const days = sourceFilter?.days ?? 60;
  const example = selected?.examples[0];
  if (compact)
    return (
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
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
      <div className="b2-explorer">
        <div>
          <Section
            title="Behavioral landscape"
            meta="Done out of total chances · lowest rate first"
            action={spread ? <Go area="people">By rep</Go> : undefined}
          >
            <div className="b2-behavior-table" role="table" aria-label="Behavioral landscape">
              <div className="b2-behavior-head b2-meta" role="row">
                {[
                  "Behavior",
                  "Done",
                  "Calls",
                  ...(hasChange ? ["Previous"] : []),
                  ...(spread ? ["Spread across reps"] : []),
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
                        onClick={(e) => {
                          e.stopPropagation();
                          openCalls(row.behavior);
                        }}
                      >
                        {counts(current)}
                      </button>
                    </div>
                    <span role="cell" data-label="Calls">
                      {current.calls}
                    </span>
                    {hasChange && (
                      <span role="cell" data-label="Previous">
                        {comparable(row) ? counts(row.previous) : "—"}
                      </span>
                    )}
                    {spread && (
                      <div role="cell" data-label="Spread across reps">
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
                                style={{ left: (100 * r.observed) / r.eligible + "%" }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  go("people", "dossier", r.rep_id, { repId: r.rep_id });
                                }}
                              />
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="b2-meta">
              {spread ? "Each dot represents a rep. " : ""}One call can include several chances.
              Changes need the same reps and at least 15 chances across 3 calls in each period.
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
                  Done in {counts(selected.current)} chances.{" "}
                  {selected.current.eligible > selected.current.observed
                    ? guide.alternative
                    : guide.win}
                </p>
                {!selected.current.sampleAdequate && (
                  <p className="b2-secondary">This sample is too small to establish a trend.</p>
                )}
                {selected.behavior === "clarification" && q.data?.period && (
                  <ObjectionResults
                    org={c.organizationId}
                    repId={repId}
                    since={q.data.period.start}
                    until={q.data.period.end}
                  />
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
                      See a successful exchange ›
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

function ObjectionResults({
  org,
  repId,
  since,
  until,
}: {
  org: string;
  repId?: string | null;
  since: string;
  until: string;
}) {
  const q = useQuery(objectionReportQuery(org, since, until, repId));
  return (
    <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
      <h3>Next steps booked</h3>
      {q.data?.cohorts?.map((row) => (
        <p key={String(row.interrupted)}>
          {row.interrupted === null
            ? "Unclassified"
            : row.interrupted
              ? "With an interruption"
              : "Without an interruption"}{" "}
          ·{" "}
          {row.known && row.booked_pct != null
            ? `${row.booked} of ${row.known} (${Math.round(row.booked_pct)}%)`
            : "No recorded results"}{" "}
          · {row.unknown} unknown
        </p>
      ))}
      {repId &&
        q.data?.patterns
          ?.filter((p) => p.topic !== "unknown" && p.topic !== "other")
          .map((p) => (
            <p key={p.topic}>
              {p.topic} · Missed clarification on {p.missed_clarifications} of {p.objections}{" "}
              objections across {p.calls} calls. {p.interruptions} interruptions in {p.classified}{" "}
              classified responses.{" "}
              {p.verified_repeats > 0 && `${p.verified_repeats} verified repeats.`}
            </p>
          ))}
      {!!q.data?.points?.length && (
        <details>
          <summary>Review objection calls ({q.data.calls})</summary>
          {q.data.points.map((point) => (
            <p key={point.call_id}>
              <Go
                area="call"
                id={point.call_id}
                view={`canonical:${point.run_id}:${point.first_anchor}`}
              >
                {new Date(point.started_at).toLocaleString()} ·{" "}
                {point.interrupted === null
                  ? "Unclassified"
                  : point.interrupted
                    ? "With interruption"
                    : "Without interruption"}{" "}
                ·{" "}
                {point.booked === null ? "Booking unknown" : point.booked ? "Booked" : "Not booked"}
              </Go>
            </p>
          ))}
        </details>
      )}
      <p className="b2-secondary">{q.data?.limitation}</p>
    </QueryState>
  );
}
