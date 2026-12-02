import { useState } from "react";
import { useLiveEvidence } from "./use-live-evidence";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Go, Notice, Section } from "../primitives";
import { QueryState } from "./QueryState";
import { BEHAVIOR_LABELS, latestBehaviorReviews } from "@/lib/coaching/behavior";
import { repsQuery } from "@/lib/queries";
import { RecordedOutcomes } from "@/components/app/coaching/RecordedOutcomes";
import { formatWhen } from "@/lib/coaching/calls";
import { ConfiguredLandscape, LiveMonitors } from "./LiveMonitors";

export function LiveIntelligence({
  home = false,
  buyers = false,
}: {
  home?: boolean;
  buyers?: boolean;
}) {
  const { service, go } = useWorkspace(),
    c = service.context!,
    e = useLiveEvidence();
  const [visible, setVisible] = useState(100);
  const observations = (e.summary?.usable ?? []).filter(
    (x) => !buyers || x.evidence.buyer.length > 0,
  );
  const reps = useQuery(repsQuery(c.organizationId));
  const names = new Map(reps.data?.map((r) => [r.id, r.name]));
  return (
    <>
      <div className="b2-toolbar">
        <Go area="intelligence">Behavioral evidence</Go>
        <Go area="people">People</Go>
        <Go area="prospects">Buyer evidence</Go>
        <Go area="knowledge">Knowledge</Go>
        <Go area="development">Development</Go>
        <Action onClick={() => void e.retry()}>Refresh</Action>
      </div>
      <h1>
        {home
          ? c.manager
            ? "Team intelligence"
            : "My intelligence"
          : buyers
            ? "Buyer evidence"
            : "Behavioral intelligence"}
      </h1>
      {!buyers && <ConfiguredLandscape />}
      <QueryState pending={e.pending} error={e.error} retry={e.retry}>
        <p>
          {e.data?.calls.length ?? 0} authorized calls in the last{" "}
          {e.preferences.data?.history_days ?? 60} days · {e.data?.runs.length ?? 0} latest retained
          analyses · {e.disputes.data?.filter((d) => d.status !== "upheld").length ?? 0} disputed
          readings excluded.
        </p>
        <Notice>
          These are the backend’s versioned behavior families. Extracted opportunities are a
          selected sample, not an exhaustive exposure denominator. The five new behavior axes remain
          unavailable until their definitions and eligibility mapping are configured. No performance
          rate or rank is inferred.
        </Notice>
        {!buyers && (
          <div className="b2-three-columns">
            {e.summary?.families.map((f) => (
              <Section key={f.family} title={BEHAVIOR_LABELS[f.family]}>
                <strong>{f.events.length} eligible observed events</strong>
                <p>
                  {f.callCount} distinct calls · {f.strengthCalls} with strengths · {f.concernCalls}{" "}
                  with concerns
                </p>
                <p>
                  {f.trend.state !== "insufficient_evidence"
                    ? "Comparable reviewed samples are available in the retained trend view."
                    : "A comparable reviewed trend is not established."}
                </p>
              </Section>
            ))}
          </div>
        )}
        <Section title={buyers ? "Observed buyer responses" : "Source-backed observations"}>
          {!observations.length ? (
            <Empty
              title="No usable observations in this period"
              action={<Go area="calls">Inspect calls</Go>}
            />
          ) : (
            observations.slice(0, home ? 8 : visible).map((x) => {
              const run = e.data?.runs.find((r) => r.id === x.run_id),
                turn = (buyers ? x.evidence.buyer : x.evidence.rep)[0];
              return (
                <article key={x.id} className="b2-card">
                  <p className="b2-meta">
                    {BEHAVIOR_LABELS[x.family]} ·{" "}
                    {names.get(x.rep_id ?? "") ?? "Authorized representative"} ·{" "}
                    {formatWhen(run?.call_occurred_at ?? null)} · {x.result}
                  </p>
                  <h3>{buyers ? x.assessment.buyer_reaction : x.assessment.rep_behavior}</h3>
                  <p>{x.assessment.interpretation}</p>
                  {turn && <blockquote>{turn.text}</blockquote>}
                  <p>{x.assessment.limitations.join(" ")}</p>
                  <button
                    className="b2-link"
                    onClick={() =>
                      go("call", turn ? `source:${x.run_id}:${turn.turn_id}` : undefined, x.call_id)
                    }
                  >
                    Inspect retained source
                  </button>
                  <p className="b2-meta">
                    {latestBehaviorReviews(
                      (e.feedback.data ?? []).filter((f) => f.event_id === x.id),
                    ).length
                      ? "Human feedback is recorded"
                      : "Model interpretation · not human verified"}
                  </p>
                </article>
              );
            })
          )}
          {observations.length > (home ? 8 : visible) &&
            (home ? (
              <Go area="intelligence">View all observations</Go>
            ) : (
              <Action onClick={() => setVisible((n) => n + 100)}>
                Show more observations ({observations.length - visible} remaining)
              </Action>
            ))}
        </Section>
        {buyers && c.manager && <RecordedOutcomes />}
      </QueryState>
      {home && <LiveMonitors />}
    </>
  );
}

export function LivePeople() {
  const { service, go } = useWorkspace(),
    c = service.context!,
    e = useLiveEvidence(),
    reps = useQuery(repsQuery(c.organizationId));
  return (
    <>
      <h1>{c.manager ? "People" : "My profile"}</h1>
      <Notice>
        Authorized identities and observed call coverage. These rows are not a ranking.
      </Notice>
      <QueryState
        pending={e.pending || reps.isPending}
        error={e.error ?? reps.error}
        retry={() => Promise.all([e.retry(), reps.refetch()])}
      >
        <div className="b2-table-scroll">
          <table>
            <thead>
              <tr>
                <th>Representative</th>
                <th>Calls in period</th>
                <th>Retained analyses</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {reps.data
                ?.filter((r) => c.manager || r.id === c.representativeId)
                .map((r) => (
                  <tr key={r.id}>
                    <th>{r.name}</th>
                    <td>{e.data?.calls.filter((x) => x.rep_id === r.id).length ?? 0}</td>
                    <td>{e.data?.runs.filter((x) => x.rep_id === r.id).length ?? 0}</td>
                    <td>
                      <button
                        className="b2-link"
                        onClick={() => go("intelligence", undefined, r.id)}
                      >
                        Inspect observations
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </QueryState>
    </>
  );
}
