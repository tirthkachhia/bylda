import {
  ArrowRight,
  ArrowLeft,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  AudioLines,
} from "lucide-react";
import { Imprint } from "../Edition";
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
  const [choice, choose] = useState<string>();
  const choices = rows.filter(
    (row) => adequate(row.current) && row.current.observed < row.current.eligible,
  );
  const focus = choices.find((row) => row.behavior === choice) ?? choices[0];
  function selectBehavior(value: string) {
    choose(value);
    document.getElementById("b2-main")?.scrollTo({ top: 0 });
  }
  const step = (d: number) =>
    selectBehavior(
      choices[(choices.indexOf(focus) + choices.length + d) % choices.length].behavior,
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
        {c.manager ? (
          <>
            {ready && behavior && lead ? (
              <div className="ed-feature">
                <div className="ed-lead" aria-live="polite" key={behavior}>
                  <h1>
                    <span className="ed-missed-count">{missed}</span>{" "}
                    <span className="ed-finding">
                      <span className="ed-missed-label">
                        missed {missed === 1 ? "chance" : "chances"}
                      </span>{" "}
                      <span>to {actions[behavior as keyof typeof actions]}.</span>
                    </span>
                  </h1>
                  <p>{lead.action}</p>
                  <div className="ed-actions">
                    <button
                      onClick={() => {
                        if (!example?.item) return openCalls();
                        go("call", undefined, example.call.id, { behavior });
                      }}
                    >
                      {example ? "Review example" : "Review calls"} <ArrowUpRight size={17} />
                    </button>
                    <button onClick={plan}>
                      Plan coaching <Plus size={16} />
                    </button>
                  </div>
                </div>
                <figure>
                  <Imprint key={behavior} missed={missed} total={ready.eligible} />
                  <figcaption>
                    <button className="ph-source" onClick={openCalls}>
                      <span>{missed} missed</span>
                      <span>{ready.observed} done</span>
                      <span>Across {ready.calls} calls</span>
                    </button>
                    {choices.length > 1 && (
                      <div className="ed-step">
                        <button aria-label="Previous behavior" onClick={() => step(-1)}>
                          <ArrowLeft size={16} />
                        </button>
                        <button aria-label="Next behavior" onClick={() => step(1)}>
                          <ArrowRight size={16} />
                        </button>
                      </div>
                    )}
                  </figcaption>
                </figure>
              </div>
            ) : (
              <div className="ed-empty">
                <h1>
                  {!q.data?.totalCalls
                    ? "Import your first call to start coaching."
                    : rows.some((r) => adequate(r.current))
                      ? "No gaps in the behaviors with enough evidence."
                      : "More calls are needed to choose a coaching focus."}
                </h1>
                <Go area="calls" view="import">
                  Import calls
                </Go>
              </div>
            )}
            <div className="ed-columns">
              <section>
                <header>
                  <h2>Calls to review</h2>
                  <Go area="calls">
                    All calls <ArrowUpRight size={14} />
                  </Go>
                </header>
                <QueryState
                  pending={calls.isPending}
                  error={calls.error || sources.error}
                  retry={() => {
                    void calls.refetch();
                    void sources.refetch();
                  }}
                >
                  {clips.map(({ call, item }, i) => (
                    <div key={call.id} className="ph-call">
                      <span className="ed-idx">0{i + 1}</span>
                      <button onClick={() => go("call", undefined, call.id, { behavior })}>
                        <strong>{callName(call)}</strong>{" "}
                        <small>
                          {call.repName ?? "Unassigned"} ·{" "}
                          {formatWhen(call.started_at ?? call.created_at)}
                        </small>
                        {item?.evidence.buyer[0]?.text && <q>{item.evidence.buyer[0].text}</q>}
                      </button>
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
                              { behavior: item.behavior_key },
                            )
                          }
                        >
                          <AudioLines size={18} />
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
              </section>
              <section>
                <header>
                  <h2>{repId ? "Rep" : "Team"} behaviors</h2>
                  <Go area="intelligence">
                    All behaviors <ArrowUpRight size={14} />
                  </Go>
                </header>
                {rows.map((r) => {
                  const { eligible, observed } = r.current;
                  const ratio = eligible ? observed / eligible : 0;
                  return (
                    <button
                      className="ed-stat"
                      key={r.behavior}
                      disabled={!eligible}
                      aria-pressed={behavior === r.behavior}
                      onClick={() => {
                        if (choices.includes(r)) {
                          selectBehavior(r.behavior);
                        } else go("calls", undefined, undefined, { behavior: r.behavior });
                      }}
                    >
                      <span>{behaviorLabels[r.behavior]}</span>
                      <span className="ed-ticks" aria-hidden>
                        {Array.from({ length: 30 }, (_, i) => (
                          <i key={i} data-on={i < Math.round(ratio * 30)} />
                        ))}
                      </span>
                      <strong title={counts(r.current)}>
                        {eligible ? Math.round(100 * ratio) + "%" : "—"}
                      </strong>
                    </button>
                  );
                })}
                <footer>
                  <small>{q.data?.totalCalls} calls in this period</small>
                  <Go area="people">
                    By rep <ArrowUpRight size={14} />
                  </Go>
                </footer>
              </section>
            </div>
            {candidate && lead && (
              <button className="ed-plan" onClick={plan}>
                <Initials name={candidate.name} />
                <div>
                  <strong>Practice with {candidate.name}</strong>
                  <small>
                    {candidate.eligible - candidate.observed} missed of {candidate.eligible} chances
                  </small>
                </div>
                <p>{lead.check}</p>
                <span>
                  Set focus <ArrowRight size={16} />
                </span>
              </button>
            )}
          </>
        ) : (
          <div className="ph-top">
            <div className="ph-card">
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
            </div>
            <aside className="ph-card ph-team">
              <h2>
                My focus{" "}
                <span className="b2-meta">
                  {q.data?.totalCalls} {q.data?.totalCalls === 1 ? "call" : "calls"}
                </span>
              </h2>

              <p>{active?.title ?? "No active focus yet."}</p>
              {active && (
                <p>
                  {active.followUp ? counts(active.followUp) : "Waiting for new chances"} · Check
                  after {active.targetEligible} chances
                </p>
              )}
              <Go area="development">Open coaching</Go>
              <h2>My progress</h2>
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
              </div>
            </aside>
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
