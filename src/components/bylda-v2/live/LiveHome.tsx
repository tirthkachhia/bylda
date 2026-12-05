import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Go, Notice, Section } from "../primitives";
import { FingerprintView, Position } from "../visualizations";
import { behaviorKeys, behaviorLabels } from "@/lib/bylda-v2/types";
import { landscapeFingerprint, landscapeQuery } from "@/lib/bylda-v2/landscape";
import { repsQuery } from "@/lib/queries";
import { BEHAVIOR_LABELS } from "@/lib/coaching/behavior";
import { formatWhen, loadCoachingCallsPage } from "@/lib/coaching/calls";
import { useLiveEvidence } from "./use-live-evidence";
import { QueryState } from "./QueryState";
import { LiveMonitors } from "./LiveMonitors";

/** PR #11's overview composition, populated only with authorized live evidence. */
export function LiveHome() {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!,
    e = useLiveEvidence();
  const reps = useQuery(repsQuery(c.organizationId));
  const profile = useQuery(
    landscapeQuery(
      c.organizationId,
      c.manager ? (sourceFilter?.repId ?? null) : c.representativeId,
      sourceFilter?.days ?? 30,
    ),
  );
  const recent = useQuery({
    queryKey: ["v2-home-calls", c.organizationId, c.manager, c.representativeId],
    queryFn: ({ signal }) =>
      loadCoachingCallsPage(
        {
          organizationId: c.organizationId,
          repId: c.manager ? null : c.representativeId,
          since: null,
        },
        0,
        signal,
      ),
  });
  const observations = e.summary?.usable ?? [],
    focus = observations.find((x) => x.result === "concern" || x.result === "mixed"),
    strengths = observations.filter((x) => x.result === "strength"),
    fingerprint = landscapeFingerprint(profile.data);
  function inspect(event: (typeof observations)[number]) {
    const turn = event.evidence.rep[0] ?? event.evidence.buyer[0];
    go("call", turn ? `source:${event.run_id}:${turn.turn_id}` : undefined, event.call_id);
  }
  const developments = (
    <Section title="Significant developments" meta="observed source sample">
      <QueryState pending={e.pending} error={e.error} retry={e.retry}>
        {e.summary?.families.map((f) => (
          <button
            className="b2-development-row"
            key={f.family}
            onClick={() => go("intelligence", "evidence")}
          >
            <strong>{BEHAVIOR_LABELS[f.family]}</strong>
            <span className="b2-secondary">
              {f.callCount} calls · {f.repCount} representatives
            </span>
            <span className="b2-count">{f.events.length} events</span>
          </button>
        ))}
        {!observations.length && (
          <Notice>No eligible observations in this period. New evidence will appear here.</Notice>
        )}
      </QueryState>
    </Section>
  );
  const priority = (
    <Section title="Development priority" action={<Go area="development">Objectives</Go>}>
      <QueryState pending={e.pending} error={e.error} retry={e.retry}>
        {focus ? (
          <>
            <h3>{focus.assessment.rep_behavior}</h3>
            <p>{focus.assessment.interpretation}</p>
            <div className="b2-actions">
              <Action onClick={() => inspect(focus)}>Inspect evidence</Action>
              <Go area="development" view="create">
                Plan an objective
              </Go>
            </div>
          </>
        ) : (
          <Notice>
            A development priority needs reviewed source evidence. Inspect calls or open your
            existing objectives.
          </Notice>
        )}
      </QueryState>
    </Section>
  );
  const patterns = (
    <Section
      title="Source-backed observations"
      action={
        <Go area="intelligence" view="evidence">
          All evidence
        </Go>
      }
    >
      {observations.slice(0, 3).map((x) => (
        <button className="b2-pattern" key={x.id} onClick={() => inspect(x)}>
          <h3>{x.assessment.rep_behavior}</h3>
          <p className="b2-meta">
            {BEHAVIOR_LABELS[x.family]} · {x.result} · one source observation
          </p>
          <p>{x.assessment.interpretation}</p>
        </button>
      ))}
      {!observations.length && (
        <Notice>Observations remain unavailable until eligible source evidence is present.</Notice>
      )}
    </Section>
  );
  const profileView = (
    <Section
      title={c.manager ? "Team behavioral profile" : "Your behavioral profile"}
      meta="observed / eligible"
    >
      <QueryState pending={profile.isPending} error={profile.error} retry={profile.refetch}>
        <FingerprintView values={fingerprint} />
      </QueryState>
      <Notice>
        Open axes have no eligible evidence. Rates show observed / eligible counts; comparisons
        require sufficient samples under the same rule version.
      </Notice>
    </Section>
  );
  const progression = (
    <Section
      title={c.manager ? "Progression" : "Personal progression"}
      meta="disjoint source periods"
    >
      <QueryState pending={profile.isPending} error={profile.error} retry={profile.refetch}>
        {behaviorKeys.map((key) => {
          const item = profile.data?.find((x) => x.behavior === key);
          return (
            <div className="b2-list-row" key={key}>
              <span>{behaviorLabels[key]}</span>
              <span className="b2-count" data-behavior={key}>
                {item?.comparable
                  ? `${Math.round(100 * (item.current.observed / item.current.eligible - item.previous.observed / item.previous.eligible))}pp`
                  : "Not comparable"}
              </span>
            </div>
          );
        })}
      </QueryState>
      <Notice>Descriptive differences do not establish coaching causation.</Notice>
    </Section>
  );
  const recentCalls = (
    <Section title="Recent conversations" action={<Go area="calls">All calls</Go>}>
      <QueryState pending={recent.isPending} error={recent.error} retry={recent.refetch}>
        {recent.data?.calls.slice(0, 4).map((call) => (
          <button
            className="b2-list-row"
            key={call.id}
            onClick={() => go("call", undefined, call.id)}
          >
            <span>
              <strong>{call.company !== "No company" ? call.company : call.contactName}</strong>
              <small>
                {formatWhen(call.started_at ?? call.created_at)} ·{" "}
                {call.disposition ?? "Outcome unavailable"}
              </small>
            </span>
            <span>{call.insight?.summary ?? call.coaching_stage ?? "Review source"}</span>
          </button>
        ))}
        {!recent.data?.calls.length && (
          <Empty
            title="No conversations yet"
            action={
              <Go area="calls" view="import">
                Import conversations
              </Go>
            }
          />
        )}
      </QueryState>
    </Section>
  );
  if (!c.manager)
    return (
      <div className="b2-personal-home">
        <div>
          <Section title="Development briefing">
            <h1>{focus?.assessment.rep_behavior ?? "Your next step starts with evidence."}</h1>
            <p>
              {focus?.assessment.interpretation ??
                "Review your conversations and active objectives to choose what to practice next."}
            </p>
            <Go area="development">Open briefing</Go>
          </Section>
          {recentCalls}
          <Section title="Winning behaviors" meta="observed strengths">
            {strengths.slice(0, 3).map((x) => (
              <button className="b2-list-row" key={x.id} onClick={() => inspect(x)}>
                <span>{x.assessment.rep_behavior}</span>
                <span>Inspect source ›</span>
              </button>
            ))}
            {!strengths.length && (
              <Notice>No eligible strengths observed in this period yet.</Notice>
            )}
            <Go area="knowledge">Learn from shared examples</Go>
          </Section>
        </div>
        <div>
          {profileView}
          {progression}
        </div>
      </div>
    );
  return (
    <>
      <div className="b2-home-intro">
        <div>
          <h1>{focus?.assessment.rep_behavior ?? "Start with your team’s evidence."}</h1>
          <p className="b2-secondary">
            {focus?.assessment.interpretation ??
              "Understand the behaviors in your conversations, the evidence behind them, and what to practice next."}
          </p>
          <Go area="reports">Read the team’s saved reports</Go>
        </div>
        {developments}
      </div>
      <div className="b2-home-main">
        <TeamLandscape />
        <div>
          {priority}
          {patterns}
        </div>
      </div>
      <div className="b2-home-bottom">
        <Section title="Behavioral relationships" meta="observed buyer response">
          {observations
            .filter((x) => x.evidence.buyer.length)
            .slice(0, 2)
            .map((x) => (
              <button className="b2-pattern" key={x.id} onClick={() => inspect(x)}>
                <h3>{x.assessment.rep_behavior}</h3>
                <p>{x.assessment.buyer_reaction}</p>
                <p className="b2-meta">One observed exchange · association, not causation</p>
              </button>
            ))}
          {!observations.some((x) => x.evidence.buyer.length) && (
            <Notice>Buyer-response evidence is unavailable for this period.</Notice>
          )}
        </Section>
        {progression}
        <div>
          <LiveMonitors />
        </div>
      </div>
      {reps.error && (
        <Notice>Representative names could not load. Evidence permissions still apply.</Notice>
      )}
    </>
  );
}
function TeamLandscape() {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!,
    reps = useQuery(repsQuery(c.organizationId));
  const [visible, setVisible] = useState(10);
  const matchingPeople = (reps.data ?? []).filter(
    (rep) => !sourceFilter?.repId || rep.id === sourceFilter.repId,
  );
  const people = matchingPeople.slice(0, visible);
  const samples = useQueries({
    queries: people.map((p) => landscapeQuery(c.organizationId, p.id, sourceFilter?.days ?? 30)),
  });
  return (
    <Section
      title="Team behavioral landscape"
      meta="rate by representative"
      action={<Go area="intelligence">Open behavioral intelligence</Go>}
    >
      <QueryState pending={reps.isPending} error={reps.error} retry={reps.refetch}>
        <div className="b2-table-scroll b2-landscape">
          <table>
            <thead>
              <tr>
                <th>Representative</th>
                {behaviorKeys.map((key) => (
                  <th key={key}>{behaviorLabels[key]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p, i) => (
                <tr key={p.id}>
                  <th>
                    <button
                      className="b2-text-button"
                      onClick={() => go("people", "dossier", p.id)}
                    >
                      {p.name}
                    </button>
                  </th>
                  {behaviorKeys.map((key) => (
                    <td key={key}>
                      <button
                        className="b2-cell-button"
                        aria-label={`${p.name}, ${behaviorLabels[key]}`}
                        onClick={() => go("intelligence", "behavior", key)}
                      >
                        <Position value={landscapeFingerprint(samples[i]?.data)[key]} color={key} />
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!people.length && <Notice>No representatives are linked to this workspace yet.</Notice>}
        {samples.some((q) => q.isError) && (
          <Notice>
            Some behavior measurements could not load.{" "}
            <Action
              onClick={() =>
                samples.forEach((q) => {
                  if (q.isError) void q.refetch();
                })
              }
            >
              Retry measurements
            </Action>
          </Notice>
        )}
        {visible < matchingPeople.length && (
          <Action onClick={() => setVisible((n) => n + 10)}>Show more representatives</Action>
        )}
        <p className="b2-meta">
          Observed / eligible selected events · open axes = not measured · small samples are not
          rankings
        </p>
      </QueryState>
    </Section>
  );
}
