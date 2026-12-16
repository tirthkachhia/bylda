import {
  ArrowRight,
  Play,
  Sparkles,
  Target,
  ArrowUpRight,
  ArrowDownRight,
  AudioLines,
} from "lucide-react";
import { Signal } from "../Phantom";
import { Rate, Initials } from "../insights";
import { callName } from "@/lib/bylda-v2/call-display";
import { useState } from "react";
import { useQuery, useInfiniteQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Go, Section, Notice } from "../primitives";

import { behaviorLabels } from "@/lib/bylda-v2/types";
import { canonicalExplorerQuery, canonicalObservationsQuery } from "@/lib/bylda-v2/canonical";
import { loadObjectives } from "@/lib/bylda-v2/development-service";
import {
  adequate,
  comparable,
  counts,
  ranked,
  prioritize,
  coachingFor,
  guidance,
} from "@/lib/bylda-v2/coaching";
import { loadCoachingCallsPage, formatWhen } from "@/lib/coaching/calls";
import { timeLabel } from "@/lib/coaching/behavior";
import { QueryState } from "./QueryState";

export function LiveHome() {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!;
  const [until] = useState(() => new Date().toISOString());
  const days = sourceFilter?.days ?? 60,
    repId = c.manager ? (sourceFilter?.repId ?? null) : c.representativeId;
  const since = new Date(Date.parse(until) - days * 86400000).toISOString();
  const q = useQuery(canonicalExplorerQuery(c.organizationId, { repId, days, until }));
  const rows = ranked(q.data?.rows);
  const focus = rows.find(
    (row) => adequate(row.current) && row.current.observed < row.current.eligible,
  );
  const behavior = focus?.behavior;
  const calls = useQuery({
    queryKey: ["v2-home-calls", c.organizationId, repId, days, behavior, until],
    enabled: !!q.data,
    queryFn: ({ signal }) =>
      loadCoachingCallsPage(
        {
          organizationId: c.organizationId,
          repId,
          since,
          review: {
            until,
            behavior: c.manager ? behavior : undefined,
            result: c.manager && behavior ? "Missed" : "All calls",
            order: c.manager ? "Worth reviewing" : "Newest",
          },
        },
        0,
        signal,
      ),
  });
  const review = calls.data?.calls.slice(0, c.manager ? 3 : 1) ?? [];
  const sources = useInfiniteQuery(
    canonicalObservationsQuery(c.organizationId, {
      callIds: review.map((x) => x.id),
      behavior: c.manager ? behavior : undefined,
    }),
  );
  const moments = prioritize(sources.data?.pages.flatMap((p) => p.items) ?? []);
  const changes = rows
    .filter(
      (r) =>
        comparable(r) &&
        r.current.observed * r.previous.eligible !== r.previous.observed * r.current.eligible,
    )
    .slice(0, 3);
  const objectives = useInfiniteQuery({
    queryKey: ["v2-objectives", c.organizationId],
    initialPageParam: 0,
    enabled: !c.manager,
    queryFn: ({ pageParam, signal }) => loadObjectives(c.organizationId, pageParam, signal),
    getNextPageParam: () => undefined,
  });
  const active = objectives.data?.pages
    .flat()
    .find(
      (o) =>
        !["completed", "draft"].includes(o.status) && repId && o.participantIds.includes(repId),
    );
  const win = moments.find((m) => m.observed),
    miss = moments.find((m) => !m.observed);
  const lead = focus && guidance[focus.behavior as keyof typeof guidance];
  const clips = review.map((call) => ({ call, item: moments.find((m) => m.call_id === call.id) }));
  const candidate = focus?.spread
    .filter((r) => (!repId || r.rep_id === repId) && r.observed < r.eligible)
    .sort((a, b) => b.eligible - b.observed - (a.eligible - a.observed))[0];
  const ready = focus?.current;
  const missed = ready ? ready.eligible - ready.observed : 0;
  const actions = {
    clarification: "clarify objections",
    discovery: "explore buyer needs",
    listening: "check understanding",
    "next-step": "agree on next steps",
  };
  const example = clips.find((x) => x.item && !x.item.observed && x.item.behavior_key === behavior);
  const plan = () => go("development", "create:" + behavior, repId ?? candidate?.rep_id);
  const openCalls = () => go("calls", undefined, undefined, { behavior });
  return (
    <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
      <div className="b2-coach-home" data-manager={c.manager}>
        <div className="ph-top">
          <div className={c.manager ? "ph-hero" : "ph-card"}>
            {c.manager ? (
              <>
                <Signal />
                <div className="ph-kicker">
                  <Sparkles size={16} /> Coaching priority
                </div>
                {ready && behavior && lead ? (
                  <>
                    <h1>
                      <em>
                        {missed} missed {missed === 1 ? "chance" : "chances"}
                      </em>{" "}
                      to {actions[behavior as keyof typeof actions]}
                    </h1>
                    <p>{lead.action}</p>
                    <div className="b2-actions">
                      <button
                        className="b2-button b2-primary"
                        onClick={() => {
                          if (!example?.item) return openCalls();
                          go("call", undefined, example.call.id, {
                            behavior,
                            repId: example.call.rep_id ?? undefined,
                          });
                        }}
                      >
                        <Play size={14} fill="currentColor" />
                        {example ? "Review example" : "Review calls"}
                      </button>
                      <button className="b2-button" onClick={plan}>
                        Plan coaching <ArrowRight size={16} />
                      </button>
                    </div>
                  </>
                ) : (
                  <h1>
                    {!q.data?.totalCalls
                      ? "Import your first call to start coaching."
                      : rows.some((r) => adequate(r.current))
                        ? "No gaps in the behaviors with enough evidence."
                        : "More calls are needed to choose a coaching focus."}
                  </h1>
                )}
                {ready ? (
                  <button className="ph-source" onClick={openCalls}>
                    <AudioLines size={15} />
                    {counts(ready)} done across {ready.calls} {ready.calls === 1 ? "call" : "calls"}{" "}
                    <ArrowRight size={14} />
                  </button>
                ) : (
                  <Go area="calls" view="import">
                    Import calls
                  </Go>
                )}
              </>
            ) : (
              <>
                <h1>{win ? coachingFor(win).win : "Your latest call"}</h1>
                {review[0] && (
                  <Go area="call" id={review[0].id}>
                    {callName(review[0])}
                  </Go>
                )}
                {[win, miss].map(
                  (m) =>
                    m && (
                      <section key={m.id}>
                        <h2>{m.observed ? "Keep doing" : "Change on your next call"}</h2>
                        <Go
                          area="call"
                          id={m.call_id}
                          view={"canonical:" + m.run_id + ":" + m.anchor}
                        >
                          {timeLabel(m.evidence.rep[0]?.start_s ?? null)} ·{" "}
                          {behaviorLabels[m.behavior_key]}
                        </Go>
                        <blockquote>{m.evidence.rep[0]?.text}</blockquote>
                        {!m.observed && <p>{coachingFor(m).action}</p>}
                      </section>
                    ),
                )}
                {!moments.length && !calls.isPending && (
                  <Notice>
                    {review.length
                      ? "There’s no verified finding on this call yet."
                      : "No calls in this period."}
                  </Notice>
                )}
              </>
            )}
          </div>
          <aside className="ph-card ph-team">
            <h2>
              {c.manager ? "Team behaviors" : "My focus"}{" "}
              <span className="b2-meta">
                {q.data?.totalCalls} {q.data?.totalCalls === 1 ? "call" : "calls"}
              </span>
            </h2>
            {!c.manager && (
              <>
                <p>{active?.title ?? "No active focus yet."}</p>
                {active && (
                  <p>
                    {active.followUp ? counts(active.followUp) : "Waiting for new chances"} · Check
                    after {active.targetEligible} chances
                  </p>
                )}
                <Go area="development">Open coaching</Go>
                <h2>My progress</h2>
              </>
            )}
            {rows.map((r) => (
              <button
                className="ph-stat"
                key={r.behavior}
                disabled={!r.current.eligible}
                onClick={() => go("calls", undefined, undefined, { behavior: r.behavior })}
              >
                <span>{behaviorLabels[r.behavior]}</span>
                <small>
                  {r.current.eligible > 0 && `${r.current.observed}/${r.current.eligible}`}
                </small>
                <Rate value={r.current} />
              </button>
            ))}
            <div className="b2-actions">
              <Go area="intelligence">All behaviors</Go>
              {c.manager && <Go area="people">By rep</Go>}
            </div>
          </aside>
        </div>
        {c.manager && (
          <div className="ph-bottom">
            <Section title="Calls worth reviewing" action={<Go area="calls">All calls</Go>}>
              <QueryState
                pending={calls.isPending}
                error={calls.error || sources.error}
                retry={() => {
                  void calls.refetch();
                  void sources.refetch();
                }}
              >
                {clips.map(({ call, item }) => (
                  <div key={call.id} className="ph-call">
                    <Initials name={call.repName ?? "Unassigned"} />
                    <button
                      onClick={() =>
                        go("call", undefined, call.id, {
                          behavior,
                          repId: call.rep_id ?? undefined,
                        })
                      }
                    >
                      <strong>{callName(call)}</strong>
                      <small>
                        {call.repName ?? "Unassigned"} ·{" "}
                        {formatWhen(call.started_at ?? call.created_at)}
                      </small>
                    </button>
                    {item && (
                      <span className="ph-badge" data-state={item.observed ? "Done" : "Missed"}>
                        {item.observed ? "Done" : "Missed"}
                      </span>
                    )}
                    {item?.evidence.rep[0]?.start_s != null ? (
                      <button
                        className="ph-play"
                        aria-label={
                          "Inspect exchange at " + timeLabel(item.evidence.rep[0].start_s)
                        }
                        onClick={() =>
                          go(
                            "call",
                            "canonical:" + item.run_id + ":" + item.evidence.rep[0].turn_id,
                            call.id,
                            { behavior: item.behavior_key, repId: call.rep_id ?? undefined },
                          )
                        }
                      >
                        <Play size={12} fill="currentColor" />
                        {timeLabel(item.evidence.rep[0].start_s)}
                      </button>
                    ) : (
                      <Go area="call" id={call.id}>
                        Review
                      </Go>
                    )}
                  </div>
                ))}
                {!review.length && (
                  <Go area="calls" view="import">
                    Import calls
                  </Go>
                )}
              </QueryState>
            </Section>
            {behavior && lead && ready && (
              <aside className="ph-card ph-plan">
                <h2>
                  <Target size={19} /> Coaching plan
                </h2>
                <h3>{behaviorLabels[behavior]}</h3>
                <p>{lead.check}</p>
                <small>Compare periods with at least 15 opportunities across 3 calls each.</small>
                {candidate && (
                  <button className="ph-person" onClick={plan}>
                    <Initials name={candidate.name} />
                    <span>
                      <strong>{candidate.name}</strong>
                      <small>
                        {candidate.eligible - candidate.observed} missed of {candidate.eligible}{" "}
                        chances
                      </small>
                    </span>
                    <span>
                      Set focus <ArrowRight size={15} />
                    </span>
                  </button>
                )}
              </aside>
            )}
          </div>
        )}
        {changes.length > 0 && (
          <Section title="What changed" meta={"Compared with the previous " + days + " days"}>
            <div className="ph-changes">
              {changes.map((r) => {
                const diff =
                  100 *
                  (r.current.observed / r.current.eligible -
                    r.previous.observed / r.previous.eligible);
                const Icon = diff > 0 ? ArrowUpRight : ArrowDownRight;
                return (
                  <button
                    key={r.behavior}
                    onClick={() => go("calls", undefined, undefined, { behavior: r.behavior })}
                  >
                    <span>{behaviorLabels[r.behavior]}</span>
                    <strong data-up={diff > 0}>
                      <Icon size={18} aria-hidden />
                      <span className="sr-only">{diff > 0 ? "Up" : "Down"}</span>
                      {Math.abs(diff) < 0.1
                        ? "<0.1"
                        : Math.abs(diff).toLocaleString(undefined, {
                            maximumFractionDigits: 1,
                          })}{" "}
                      pts
                    </strong>
                    <small>
                      {counts(r.previous)} → {counts(r.current)}
                    </small>
                  </button>
                );
              })}
            </div>
          </Section>
        )}
      </div>
    </QueryState>
  );
}
