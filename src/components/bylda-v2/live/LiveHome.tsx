import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Go, Notice, Section } from "../primitives";
import { FingerprintView, Position, BehaviorIcon } from "../visualizations";
import { behaviorKeys, behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { landscapeFingerprint, landscapeQuery } from "@/lib/bylda-v2/landscape";
import { repsQuery } from "@/lib/queries";
import { BEHAVIOR_LABELS } from "@/lib/coaching/behavior";
import { formatWhen, loadCoachingCallsPage } from "@/lib/coaching/calls";
import { useLiveEvidence } from "./use-live-evidence";
import { QueryState } from "./QueryState";
import { LiveMonitors } from "./LiveMonitors";
import { canonicalExplorerQuery } from "@/lib/bylda-v2/canonical";
import { Change } from "./LiveBehavioral";
import { HomeBehaviorInspector } from "./HomeBehaviorInspector";

/** PR #11's overview composition, populated only with authorized live evidence. */
export function LiveHome() {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!,
    e = useLiveEvidence();
  const reps = useQuery(repsQuery(c.organizationId));
  const explorer = useQuery(
    canonicalExplorerQuery(c.organizationId, {
      days: sourceFilter?.days ?? 60,
      repId: c.manager ? sourceFilter?.repId : c.representativeId,
    }),
  );
  const profile = useQuery(
    landscapeQuery(
      c.organizationId,
      c.manager ? (sourceFilter?.repId ?? null) : c.representativeId,
      sourceFilter?.days ?? 60,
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
  const previews = observations.filter((x) => x.id !== focus?.id).slice(0, 2);
  function inspect(event: (typeof observations)[number]) {
    const turn = event.evidence.rep[0] ?? event.evidence.buyer[0];
    go("call", turn ? `source:${event.run_id}:${turn.turn_id}` : undefined, event.call_id);
  }
  const developments = (
    <Section title="Significant developments" meta="observed source sample">
      <QueryState pending={explorer.isPending} error={explorer.error} retry={explorer.refetch}>
        {explorer.data?.rows
          .filter((row) => row.current.eligible > 0)
          .slice(0, 3)
          .map((row) => (
            <button
              className="b2-development-row"
              key={row.behavior}
              onClick={() => go("intelligence", "behavior", row.behavior)}
            >
              <strong>{behaviorLabels[row.behavior]}</strong>
              <span className="b2-secondary">
                {row.current.calls} calls · {row.spread.length} representatives
              </span>
              <span className="b2-count">
                {row.comparable ? (
                  <Change row={row} />
                ) : (
                  `${row.current.observed}/${row.current.eligible}`
                )}
              </span>
            </button>
          ))}
        {!explorer.data?.rows.some((row) => row.current.eligible > 0) && (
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
            <h3 className="b2-home-preview">
              {focus.assessment.coaching_action || focus.assessment.rep_behavior}
            </h3>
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
      {previews.map((x) => (
        <button className="b2-pattern" key={x.id} onClick={() => inspect(x)}>
          <h3>{BEHAVIOR_LABELS[x.family]}</h3>
          <p className="b2-meta">{x.result} · one source observation</p>
          <p className="b2-home-preview">{x.assessment.rep_behavior}</p>
        </button>
      ))}
      {!previews.length &&
        explorer.data?.rows
          .filter((row) => row.current.observed > 0)
          .slice(0, 2)
          .map((row) => (
            <button
              className="b2-pattern"
              key={row.behavior}
              onClick={() => go("intelligence", "patterns", row.behavior)}
            >
              <h3>{behaviorLabels[row.behavior]}</h3>
              <p>
                {row.current.observed} observations across {row.observedCalls} conversations ·{" "}
                {row.recurring ? "recurring source sample" : "descriptive sample"}
              </p>
            </button>
          ))}
      {!previews.length && !explorer.data?.rows.some((row) => row.current.observed > 0) && (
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
    <div className="b2-manager-home">
      <div className="b2-home-intro">
        <div>
          <h1>
            {focus
              ? `Review ${BEHAVIOR_LABELS[focus.family].toLowerCase()}.`
              : "Start with your team’s evidence."}
          </h1>
          <p className="b2-secondary">
            {explorer.data
              ? `${explorer.data.eligibleCalls} of ${explorer.data.totalCalls} conversations have eligible behavior evidence in this period.`
              : "Review team behaviors and the conversations behind them."}
          </p>
          <Go area="reports">Read the team’s saved reports</Go>
        </div>
        {developments}
      </div>
      <div className="b2-home-main">
        <div className="b2-home-landscape">
          <TeamLandscape />
          <div className="b2-home-measurements">
            <Section title="Behavioral relationships" meta="observed buyer response">
              {observations
                .filter((x) => x.evidence.buyer.length)
                .slice(0, 2)
                .map((x) => (
                  <button className="b2-pattern" key={x.id} onClick={() => inspect(x)}>
                    <h3 className="b2-home-preview">{x.assessment.rep_behavior}</h3>
                    <p className="b2-home-preview">{x.assessment.buyer_reaction}</p>
                  </button>
                ))}
              {!observations.some((x) => x.evidence.buyer.length) && (
                <Notice>Buyer-response evidence is unavailable for this period.</Notice>
              )}
            </Section>
            {progression}
          </div>
        </div>
        <div className="b2-home-coaching">
          {priority}
          {patterns}
          <LiveMonitors />
        </div>
      </div>
      {reps.error && (
        <Notice>Representative names could not load. Evidence permissions still apply.</Notice>
      )}
    </div>
  );
}
function TeamLandscape() {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!,
    reps = useQuery(repsQuery(c.organizationId));
  const [visible, setVisible] = useState(10);
  const [selected, setSelected] = useState<{
    repId: string;
    behavior: BehaviorKey;
    trigger: HTMLButtonElement;
  } | null>(null);
  const matchingPeople = (reps.data ?? []).filter(
    (rep) => !sourceFilter?.repId || rep.id === sourceFilter.repId,
  );
  const people = matchingPeople.slice(0, visible);
  const days = sourceFilter?.days ?? 60;
  const samples = useQueries({
    queries: people.map((p) => landscapeQuery(c.organizationId, p.id, days)),
  });
  const team = useQuery(landscapeQuery(c.organizationId, null, days));
  const selectedIndex = people.findIndex((person) => person.id === selected?.repId);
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
                  <th key={key}>
                    <BehaviorIcon behavior={key} />
                    {behaviorLabels[key]}
                  </th>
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
                        aria-haspopup="dialog"
                        aria-expanded={selected?.repId === p.id && selected.behavior === key}
                        disabled={samples[i]?.isPending}
                        onClick={(event) =>
                          setSelected({
                            repId: p.id,
                            behavior: key,
                            trigger: event.currentTarget,
                          })
                        }
                      >
                        <Position
                          value={landscapeFingerprint(samples[i]?.data)[key]}
                          color={key}
                          comparison={(() => {
                            const current = landscapeFingerprint(team.data)[key];
                            return current ? current.observed / current.eligible : undefined;
                          })()}
                        />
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
          Observed / eligible opportunities · dot = representative rate · tick = team rate · small
          samples are not rankings
        </p>
      </QueryState>
      {selected && selectedIndex >= 0 && (
        <HomeBehaviorInspector
          rep={people[selectedIndex]}
          behavior={selected.behavior}
          sample={samples[selectedIndex]?.data?.find((row) => row.behavior === selected.behavior)}
          team={team.data?.find((row) => row.behavior === selected.behavior)}
          trigger={selected.trigger}
          onClose={() => setSelected(null)}
        />
      )}
    </Section>
  );
}
