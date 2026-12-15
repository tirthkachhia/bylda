import { useState } from "react";
import { useQuery, useInfiniteQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Go, Action, Section, Notice } from "../primitives";
import { BehaviorIcon } from "../visualizations";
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
import { loadCoachingCallsPage, callTitle, formatWhen } from "@/lib/coaching/calls";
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
    .filter((r) => r.observed < r.eligible)
    .sort((a, b) => b.eligible - b.observed - (a.eligible - a.observed))[0];
  const ready = focus?.current;
  return (
    <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
      <div className="b2-coach-home" data-manager={c.manager}>
        <div className="b2-coach-grid">
          <div>
            {c.manager ? (
              <>
                <h2 className="sr-only">Coach this first</h2>
                {ready && behavior && lead ? (
                  <>
                    <h1>
                      <button
                        className="b2-lead-link"
                        onClick={() => go("calls", undefined, undefined, { behavior })}
                      >
                        {behaviorLabels[behavior]} — done in {counts(ready)} chances.
                      </button>
                    </h1>
                    <p>{lead.action}</p>
                    <div className="b2-actions">
                      <button
                        className="b2-link"
                        onClick={() => go("calls", undefined, undefined, { behavior })}
                      >
                        Review {ready.calls} {ready.calls === 1 ? "call" : "calls"} ›
                      </button>
                      <Go area="reports">Open reports</Go>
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
                <p className="b2-meta">
                  Based on {q.data?.totalCalls} {q.data?.totalCalls === 1 ? "call" : "calls"} in the
                  last {days} days. A focus needs 15 chances across 3 calls.
                </p>
              </>
            ) : (
              <>
                <h1>{win ? coachingFor(win).win : "Your latest call"}</h1>
                {review[0] && (
                  <Go area="call" id={review[0].id}>
                    {callTitle(review[0])}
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
          <aside className="b2-audit-panel">
            <h2>
              {c.manager ? "Team behaviors" : "My focus"}{" "}
              <span className="b2-meta"> · last {days} days</span>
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
                className="b2-audit-row"
                key={r.behavior}
                disabled={!r.current.eligible}
                onClick={() => go("calls", undefined, undefined, { behavior: r.behavior })}
              >
                <BehaviorIcon behavior={r.behavior} />
                <span>{behaviorLabels[r.behavior]}</span>
                <span className="b2-meta">
                  {r.current.calls} {r.current.calls === 1 ? "call" : "calls"}
                </span>
                <strong>
                  {counts(r.current)}
                  {r.current.eligible ? " done" : ""}
                </strong>
              </button>
            ))}
            <div className="b2-actions">
              <Go area="intelligence">All behaviors</Go>
              {c.manager && <Go area="people">By rep</Go>}
            </div>
          </aside>
        </div>
        {changes.length > 0 && (
          <Section title="What changed" meta={"Previous → last " + days + " days"}>
            {changes.map((r) => (
              <p key={r.behavior}>
                {behaviorLabels[r.behavior]} · {counts(r.previous)} → {counts(r.current)}
              </p>
            ))}
          </Section>
        )}
        {c.manager && (
          <div className="b2-home-review">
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
                  <div key={call.id} className="b2-review-row">
                    {item && <BehaviorIcon behavior={item.behavior_key} />}
                    <div>
                      <h3>{callTitle(call)}</h3>
                      <span className="b2-meta">
                        {call.repName}
                        {!callTitle(call).startsWith("Call · ") &&
                          " · " + formatWhen(call.started_at ?? call.created_at)}
                      </span>
                    </div>
                    {item?.evidence.rep[0]?.start_s != null && (
                      <button
                        className="b2-link"
                        onClick={() =>
                          go(
                            "call",
                            "canonical:" + item.run_id + ":" + item.evidence.rep[0].turn_id,
                            call.id,
                            { behavior: item.behavior_key, repId: call.rep_id ?? undefined },
                          )
                        }
                      >
                        {timeLabel(item.evidence.rep[0].start_s)}
                      </button>
                    )}
                    <span>
                      {item
                        ? behaviorLabels[item.behavior_key] +
                          " · " +
                          (item.observed ? "Done" : "Missed")
                        : ""}
                    </span>
                    <Action
                      onClick={() =>
                        go("call", undefined, call.id, {
                          behavior,
                          repId: call.rep_id ?? undefined,
                        })
                      }
                    >
                      Review call
                    </Action>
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
              <aside>
                <Section title="Development priority">
                  <h3>{behaviorLabels[behavior]}</h3>
                  <p>{lead.question}</p>
                  <div className="b2-actions">
                    <Action onClick={() => go("calls", undefined, undefined, { behavior })}>
                      Inspect evidence
                    </Action>
                    {candidate && (
                      <button
                        className="b2-link"
                        onClick={() => go("development", "create:" + behavior, candidate.rep_id)}
                      >
                        Assign to {candidate.name}
                      </button>
                    )}
                  </div>
                </Section>
                <Section title="How we’ll check">
                  <p>{lead.check}</p>
                </Section>
              </aside>
            )}
          </div>
        )}
      </div>
    </QueryState>
  );
}
