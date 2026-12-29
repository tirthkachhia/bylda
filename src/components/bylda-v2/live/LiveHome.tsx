import {
  ArrowRight,
  ArrowLeft,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  AudioLines,
  RefreshCw,
} from "lucide-react";
import { useSales } from "@/lib/bylda-v2/sales-service";
import { priorities } from "@/lib/bylda-v2/sales";
import { SalesPanel } from "./SalesEvidence";
import { Imprint } from "../Edition";
import { Initials } from "../insights";
import { callName } from "@/lib/bylda-v2/call-display";
import { useRef, useState } from "react";
import { useQuery, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Go, Section, Notice } from "../primitives";

import { behaviorLabels } from "@/lib/bylda-v2/types";
import {
  canonicalExplorerQuery,
  canonicalObservationsQuery,
  type CanonicalExplorerRow,
} from "@/lib/bylda-v2/canonical";
import { repsQuery } from "@/lib/queries";
import { loadObjectives } from "@/lib/bylda-v2/development-service";
import { nextFocus, focusTask } from "@/lib/bylda-v2/focus-review";
import {
  clean,
  adequate,
  comparable,
  counts,
  ranked,
  prioritize,
  coachingFor,
  guidance,
} from "@/lib/bylda-v2/coaching";
import { loadCoachingCallsPage, formatCallTime } from "@/lib/coaching/calls";
import { timeLabel } from "@/lib/coaching/behavior";
import { QueryState } from "./QueryState";
import { useVisibleRefresh } from "./use-visible-refresh";
import { TeamLandscape } from "./TeamLandscape";
import { InviteRep } from "./InviteRep";
import "./behavior-profile-colors.css";
import "./live-charts.css";

const measures = ["Rate", "Change", "Volume"] as const;

function BehaviorProfile({
  rows,
  onOpen,
}: {
  rows: CanonicalExplorerRow[];
  onOpen: (behavior: string) => void;
}) {
  const [choice, setChoice] = useState<string>();
  const [measure, setMeasure] = useState<(typeof measures)[number]>("Rate");
  const active =
    rows.find((row) => row.behavior === choice) ??
    rows.find((row) => row.current.eligible > 0) ??
    rows[0];
  return (
    <>
      <section className="studio-profile" aria-label="Behavioral profile">
        <h2>Behavioral profile</h2>
        {active ? (
          <>
            <small>Selected · {behaviorLabels[active.behavior]}</small>
            <button className="studio-profile-graphic" onClick={() => onOpen(active.behavior)}>
              <svg viewBox="0 0 160 160" aria-hidden="true">
                {rows.map((row, index) => {
                  const radius = 36 + index * 10;
                  const fraction = row.current.eligible
                    ? row.current.observed / row.current.eligible
                    : 0;
                  return (
                    <g
                      key={row.behavior}
                      data-behavior={row.behavior}
                      transform={`rotate(${-95 + index * 14} 80 80)`}
                    >
                      <circle cx="80" cy="80" r={radius} pathLength="100" strokeDasharray="22 3" />
                      {fraction > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={radius}
                          pathLength="100"
                          data-selected={row === active}
                          strokeDasharray={`${96 * fraction} 100`}
                        />
                      )}
                    </g>
                  );
                })}
              </svg>
              <span>
                <strong>
                  {active.current.eligible
                    ? `${Math.round((100 * active.current.observed) / active.current.eligible)}%`
                    : "—"}
                </strong>
                <small>
                  {active.current.eligible
                    ? counts(active.current) + " eligible"
                    : "No opportunities"}
                </small>
              </span>
            </button>
          </>
        ) : (
          <p>No verified measurements for this period.</p>
        )}
      </section>
      <section className="studio-rates" aria-label="Observed behavioral rates">
        <header>
          <h2>Observed behavioral rates</h2>
          <div className="studio-measures" role="group" aria-label="Behavior measure">
            {measures.map((item) => (
              <button key={item} aria-pressed={item === measure} onClick={() => setMeasure(item)}>
                {item}
              </button>
            ))}
          </div>
        </header>
        {rows.map((row) => {
          const current = row.current.eligible ? row.current.observed / row.current.eligible : null;
          const delta =
            current !== null && comparable(row)
              ? Math.round(100 * (current - row.previous.observed / row.previous.eligible))
              : null;
          const volume =
            row.current.eligible / Math.max(1, ...rows.map((item) => item.current.eligible));
          const fill =
            measure === "Volume"
              ? volume
              : measure === "Change"
                ? Math.abs(delta ?? 0) / 100
                : (current ?? 0);
          return (
            <div
              className="studio-rate-row"
              key={row.behavior}
              data-behavior={row.behavior}
              data-selected={row === active}
            >
              <button aria-pressed={row === active} onClick={() => setChoice(row.behavior)}>
                <span>{behaviorLabels[row.behavior]}</span>
                <span className="studio-segments" aria-hidden="true">
                  {Array.from({ length: 12 }, (_, index) => (
                    <i key={index} data-filled={index < Math.round(12 * fill)} />
                  ))}
                </span>
                <strong>
                  {measure === "Volume"
                    ? `${row.current.observed}/${row.current.eligible}`
                    : measure === "Change"
                      ? delta === null
                        ? "—"
                        : `${delta > 0 ? "+" : ""}${delta} pp`
                      : current === null
                        ? "—"
                        : `${Math.round(current * 100)}%`}
                </strong>
              </button>
              <button
                aria-label={`Open evidence for ${behaviorLabels[row.behavior]}`}
                onClick={() => onOpen(row.behavior)}
              >
                <ArrowUpRight size={14} />
              </button>
            </div>
          );
        })}
      </section>
    </>
  );
}

export function LiveHome() {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!;
  const [initialUntil] = useState(() => new Date().toISOString());
  const windowEnd = useRef(initialUntil);
  const qc = useQueryClient();
  const days = sourceFilter?.days ?? 60,
    repId = c.manager ? (sourceFilter?.repId ?? null) : c.representativeId;
  const explorer = canonicalExplorerQuery(c.organizationId, { repId, days });
  const q = useQuery({
    ...explorer,
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryKey: [...explorer.queryKey, "home", c.userId, c.manager ? "manager" : "rep"],
    queryFn: (context) =>
      canonicalExplorerQuery(c.organizationId, { repId, days, until: windowEnd.current }).queryFn!(
        context,
      ),
  });
  const roster = useQuery({ ...repsQuery(c.organizationId), enabled: !c.manager && !!repId });
  const rows = ranked(q.data?.rows);
  const sales = useSales(c, { rep: repId, days });
  const order = sales.data?.rows && !sales.error ? priorities(sales.data) : [];
  const [choice, choose] = useState<string>();
  const choices = rows.filter(
    (row) => adequate(row.current) && row.current.observed < row.current.eligible,
  );
  const focus =
    choices.find((row) => row.behavior === choice) ??
    order.map((p) => choices.find((row) => row.behavior === p.behavior)).find(Boolean) ??
    choices[0];
  const rationale = order.find((p) => p.behavior === focus?.behavior);
  function selectBehavior(value: string) {
    choose(value);
    document.getElementById("b2-main")?.scrollTo({ top: 0 });
  }
  const step = (d: number) =>
    choose(choices[(choices.indexOf(focus) + choices.length + d) % choices.length].behavior);
  const behavior = focus?.behavior;
  const calls = useQuery({
    queryKey: ["v2-home-calls", c.organizationId, repId, days, behavior, c.userId, c.manager],
    enabled: !!q.data,
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => {
      const until = windowEnd.current;
      return loadCoachingCallsPage(
        {
          organizationId: c.organizationId,
          repId,
          since: new Date(Date.parse(until) - days * 86400000).toISOString(),
          review: {
            until,
            behavior: c.manager ? behavior : undefined,
            result: c.manager && behavior ? "Missed" : "All calls",
            order: c.manager ? "Worth reviewing" : "Newest",
          },
        },
        0,
        signal,
      );
    },
  });
  function refreshHome() {
    windowEnd.current = new Date().toISOString();
    void q.refetch({ cancelRefetch: false });
    void qc.refetchQueries({ queryKey: ["v2-objectives", c.organizationId], type: "active" });
    void qc.refetchQueries({
      queryKey: ["canonical-observations", c.organizationId],
      type: "active",
    });
    if (q.data) void calls.refetch({ cancelRefetch: false });
    // Refresh the already visible team matrix and contextual sales aggregates without remounting.
    if (c.manager) {
      void qc.refetchQueries({
        queryKey: ["canonical-explorer", c.organizationId],
        type: "active",
        predicate: (query) => query.queryKey[3] !== "home",
      });
      void qc.refetchQueries({ queryKey: ["v2-landscape", c.organizationId], type: "active" });
    }
    void sales.refetch({ cancelRefetch: false });
  }
  useVisibleRefresh(true, () => {
    if (!q.isFetching && !calls.isFetching) refreshHome();
  });
  const review = calls.data?.calls.slice(0, c.manager ? 3 : 4) ?? [];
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
    enabled: !!c.organizationId,
    queryFn: ({ pageParam, signal }) => loadObjectives(c.organizationId, pageParam, signal),
    getNextPageParam: () => undefined,
  });
  const active = nextFocus(objectives.data?.pages.flat() ?? [], repId);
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
  const openFocus = () => go("development", "focus", active?.id);
  const openCalls = () => go("calls", undefined, undefined, { behavior });
  const openPersonalEvidence = (key: string) =>
    go("calls", undefined, undefined, { behavior: key });
  const personalBehavior = active?.behavior ?? (miss ?? win)?.behavior_key ?? rows[0]?.behavior;
  const personalSample = rows.find((row) => row.behavior === personalBehavior)?.current;
  const personalGuide = personalBehavior && guidance[personalBehavior as keyof typeof guidance];
  const name = roster.data?.find((person) => person.id === repId)?.name;
  const progression = rows.find((row) => row.behavior === personalBehavior && comparable(row));
  return (
    <QueryState pending={q.isPending} error={q.error} retry={refreshHome}>
      <div className="b2-coach-home studio-home" data-manager={c.manager}>
        <header className="studio-page-title">
          <div>
            <h1>{c.manager ? "Team intelligence" : "Your development"}</h1>
            <p>
              {!c.manager && name && <>{name} · </>}
              {q.data?.eligibleCalls ?? 0} conversations with behavioral evidence
              {!c.manager && personalSample?.eligible
                ? ` · ${personalSample.eligible} eligible opportunities`
                : ""}
            </p>
          </div>
          <div className="studio-title-actions">
            <button
              className="b2-button"
              type="button"
              onClick={refreshHome}
              disabled={q.isFetching || calls.isFetching}
            >
              {!c.manager && <RefreshCw className="studio-refresh-icon" size={16} aria-hidden />}
              <span>Refresh home</span>
            </button>
            {c.manager && (
              <>
                <InviteRep organizationId={c.organizationId} managerId={c.userId} />
                <Go area="development">Coaching agenda</Go>
                <Go area="reports" view="team">
                  Team report
                </Go>
              </>
            )}
          </div>
        </header>
        {sales.error ? (
          <button className="b2-link" onClick={() => void sales.refetch()}>
            Retry sales results
          </button>
        ) : (
          sales.data?.rows && (
            <SalesPanel
              data={sales.data}
              behavior={behavior}
              days={days}
              open={(id) => go("call", undefined, id)}
            />
          )
        )}
        {c.manager ? (
          <>
            <div className="studio-manager-top">
              <TeamLandscape days={days} presentation="home" />
              <aside className="studio-manager-focus">
                <h2>Significant developments</h2>
                {ready && behavior && lead ? (
                  <div className="ed-feature">
                    <div className="ed-lead" aria-live="polite" key={behavior}>
                      <h3>
                        <span className="ed-missed-count">{missed}</span>{" "}
                        <span className="ed-finding">
                          <span className="ed-missed-label">
                            missed {missed === 1 ? "chance" : "chances"}
                          </span>{" "}
                          <span>to {actions[behavior as keyof typeof actions]}.</span>
                        </span>
                      </h3>
                      <p>{lead.action}</p>
                      <details>
                        <summary>Why this focus?</summary>
                        {rationale ? (
                          <p>
                            {rationale.missed} calls with misses · {rationale.recent} in 14 days ·{" "}
                            {rationale.linked} linked deals · {rationale.minutes} minutes of
                            recordings. Each recent call counts twice. Shorter review time breaks
                            ties.
                          </p>
                        ) : (
                          <p>
                            Lowest observed rate among supported options unless you selected another
                            behavior. Recent paired reviews are still limited.
                          </p>
                        )}
                      </details>
                      <div className="ed-actions">
                        <button
                          onClick={() => {
                            if (!example?.item) return openCalls();
                            go(
                              "call",
                              "canonical:" + example.item.run_id + ":" + example.item.anchor,
                              example.call.id,
                              { behavior },
                            );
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
                      <Imprint key={behavior} missed={missed} total={ready.eligible} dense />
                      <figcaption>
                        <button className="ph-source" onClick={openCalls}>
                          <span>{missed} missed</span>
                          <span>{ready.observed} done</span>
                          <span>Across {ready.calls} calls</span>
                        </button>
                        {choices.length > 1 && (
                          <div className="ed-step">
                            <button
                              type="button"
                              aria-label="Previous behavior"
                              onClick={() => step(-1)}
                            >
                              <ArrowLeft size={16} />
                            </button>
                            <button
                              type="button"
                              aria-label="Next behavior"
                              onClick={() => step(1)}
                            >
                              <ArrowRight size={16} />
                            </button>
                          </div>
                        )}
                      </figcaption>
                    </figure>
                  </div>
                ) : (
                  <div className="ed-empty">
                    <h3>
                      {!q.data?.totalCalls
                        ? repId
                          ? "No calls for this rep in this period."
                          : "Start with a call."
                        : rows.some((r) => adequate(r.current))
                          ? "No gaps in the behaviors with enough evidence."
                          : "Review an example while the sample grows."}
                    </h3>
                    {!!q.data?.totalCalls && !rows.some((r) => adequate(r.current)) && (
                      <p>
                        {q.data.eligibleCalls} of {q.data.totalCalls} conversations have behavioral
                        evidence. A pattern needs at least 15 opportunities for the same behavior
                        across 3 calls.
                      </p>
                    )}
                    {q.data?.totalCalls ? (
                      <Go area="intelligence">See all behaviors</Go>
                    ) : (
                      <div className="grid gap-3">
                        <p>
                          Choose the rep, then add a recording or a TXT transcript. You can review
                          one call before a team pattern is available.
                        </p>
                        <div className="flex flex-wrap gap-4">
                          <Go area="calls" view="import">
                            Import calls
                          </Go>
                          {!repId && (
                            <Go area="admin" view="team">
                              Set up team access
                            </Go>
                          )}
                        </div>
                        <a className="b2-link" href="/app/crm/calls?view=status">
                          Check import status
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </aside>
            </div>
            <div className="studio-manager-links">
              <section className="studio-side-note">
                <h2>Development priorities</h2>
                {active ? (
                  <>
                    <p>
                      <strong>{active.title}</strong> · {focusTask(active).title}
                    </p>
                    <button className="b2-link" onClick={openFocus}>
                      Review focus evidence ›
                    </button>
                  </>
                ) : (
                  <>
                    <p>{lead?.action ?? "Review coaching activities and assign the next focus."}</p>
                    <Go area="development">Review coaching plan</Go>
                  </>
                )}
              </section>
              <section className="studio-side-note">
                <h2>Emerging patterns</h2>
                <p>
                  {rows.some((row) => row.recurring)
                    ? "Explore behaviors that recurred across calls."
                    : "Review the patterns supported by call evidence."}
                </p>
                <Go area="intelligence">Explore behaviors</Go>
              </section>
              <section className="studio-side-note">
                <h2>Behavioral relationships</h2>
                <p>Check meeting attendance against the buyer’s response.</p>
                <Go area="intelligence">Open the behavioral landscape</Go>
              </section>
              <section className="studio-side-note">
                <h2>Team progression</h2>
                {changes.length ? (
                  <ul className="b2-progression-bars">
                    {changes.map(({ behavior, current, previous }) => {
                      const difference =
                        (current.observed / current.eligible -
                          previous.observed / previous.eligible) *
                        100;
                      return (
                        <li key={behavior} data-behavior={behavior}>
                          <span>{behaviorLabels[behavior]}</span>
                          <span className="b2-progression-axis" aria-hidden="true">
                            <i
                              style={{
                                left: `${50 + Math.min(0, difference / 2)}%`,
                                width: `${Math.abs(difference) / 2}%`,
                              }}
                            />
                          </span>
                          <strong>
                            {difference < 0 ? "−" : "+"}
                            {Math.abs(difference).toFixed(1)} pp
                          </strong>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p>No measured change across comparable periods.</p>
                )}
                <Go area="intelligence" view="trends">
                  Weekly rates
                </Go>
              </section>
            </div>
            <div className="ed-columns">
              <section>
                <header>
                  <h2>Calls to review</h2>
                  <Go area="calls">All calls</Go>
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
                          {call.repName ?? "Unassigned"} · {formatCallTime(call)}
                        </small>
                        {item?.explanation ? (
                          <span className="bylda-takeaway">
                            <span className="sr-only">AI interpretation. </span>
                            {clean(item.explanation)}
                          </span>
                        ) : (
                          item?.evidence.buyer[0]?.text && <q>{item.evidence.buyer[0].text}</q>
                        )}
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
                  <Go area="intelligence">All behaviors</Go>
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
                  <Go area="people">By rep</Go>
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
          <>
            <div className="studio-rep-top">
              <section className="studio-brief">
                <h2>Development briefing</h2>
                <small>{active ? "Active objective" : "Latest verified call evidence"}</small>
                <div className="studio-brief-body">
                  <div>
                    <h3>
                      {active?.title ??
                        (miss
                          ? "Practice on your next call."
                          : win
                            ? coachingFor(win).win
                            : "Your next call starts here.")}
                    </h3>
                    <p>
                      {active
                        ? focusTask(active).title
                        : miss
                          ? coachingFor(miss).action
                          : (personalGuide?.action ??
                            (!review.length
                              ? "Add a recording or a TXT transcript to review the buyer’s words and practice your response."
                              : "Review recent conversations for your next coaching focus."))}
                    </p>
                    <div className="studio-brief-actions">
                      {!active && !review.length && !calls.isPending && !calls.error && (
                        <Go area="calls" view="import">
                          Import calls
                        </Go>
                      )}
                      <Go area="development" view="focus" id={active?.id}>
                        Open coaching
                      </Go>
                      {personalBehavior && (
                        <button onClick={() => openPersonalEvidence(personalBehavior)}>
                          Inspect exchanges <ArrowUpRight size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                  {personalBehavior && !!personalSample?.eligible && (
                    <figure className="studio-wave">
                      <button
                        onClick={() => openPersonalEvidence(personalBehavior)}
                        aria-label={`Inspect ${behaviorLabels[personalBehavior]} exchanges`}
                      >
                        <Imprint
                          missed={personalSample.eligible - personalSample.observed}
                          total={personalSample.eligible}
                          dense
                        />
                      </button>
                      <figcaption>
                        <strong>
                          {personalSample.observed} of {personalSample.eligible}
                        </strong>{" "}
                        opportunities observed
                      </figcaption>
                    </figure>
                  )}
                </div>
              </section>
              <section className="studio-recent">
                <h2>Recent conversations</h2>
                <small>Newest first</small>
                <QueryState pending={calls.isPending} error={calls.error} retry={refreshHome}>
                  {clips.map(({ call, item }) => (
                    <button
                      className="studio-recent-row"
                      key={call.id}
                      onClick={() =>
                        go(
                          "call",
                          item ? "canonical:" + item.run_id + ":" + item.anchor : undefined,
                          call.id,
                        )
                      }
                    >
                      <img src="/figma/studio/play.svg" alt="" />
                      <span>
                        <strong>{callName(call)}</strong>
                        {item?.explanation && (
                          <span className="bylda-takeaway">
                            <span className="sr-only">AI interpretation. </span>
                            {clean(item.explanation)}
                          </span>
                        )}
                      </span>
                      <time>{formatCallTime(call)}</time>
                    </button>
                  ))}
                  {!review.length && <p>No calls in this period.</p>}
                </QueryState>
                <Go area="calls">Open your calls</Go>
              </section>
            </div>
            <div className="studio-rep-evidence">
              <BehaviorProfile rows={rows} onOpen={openPersonalEvidence} />
              <section className="studio-side-note">
                <h2>Winning behaviors</h2>
                {win ? (
                  <>
                    <p>{coachingFor(win).win}</p>
                    <Go
                      area="call"
                      id={win.call_id}
                      view={"canonical:" + win.run_id + ":" + win.anchor}
                    >
                      Review winning example
                    </Go>
                  </>
                ) : (
                  <p>Verified examples will appear as your calls are analyzed.</p>
                )}
              </section>
            </div>
            <div className="studio-rep-lower">
              <section className="studio-side-note">
                <h2>Individual progression</h2>
                <p>
                  {active?.followUp
                    ? `Latest check-in · ${counts(active.followUp)}`
                    : "Compare verified behaviors over time."}
                </p>
                {progression && (
                  <div className="studio-progression">
                    <svg
                      viewBox="0 0 360 44"
                      role="img"
                      aria-label={`${behaviorLabels[progression.behavior]}: previous ${counts(progression.previous)}, current ${counts(progression.current)}`}
                      preserveAspectRatio="none"
                    >
                      <path d="M10 35H350" stroke="var(--line)" />
                      <path
                        d={`M12 ${36 - (28 * progression.previous.observed) / progression.previous.eligible} L348 ${36 - (28 * progression.current.observed) / progression.current.eligible}`}
                        stroke="var(--accent)"
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                        fill="none"
                      />
                    </svg>
                    <div>
                      <span>Previous period</span>
                      <span>Current period</span>
                    </div>
                  </div>
                )}
                <Go area="reports">View reports</Go>
              </section>
              <section className="studio-side-note">
                <h2>Shared examples</h2>
                <p>Review the examples and instructions attached to your coaching.</p>
                <Go area="knowledge">Open knowledge</Go>
              </section>
            </div>
          </>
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
