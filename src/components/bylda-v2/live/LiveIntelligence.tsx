import { useState } from "react";
import { useLiveEvidence } from "./use-live-evidence";
import { useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Modal, Notice, Section } from "../primitives";
import { QueryState } from "./QueryState";
import { BEHAVIOR_LABELS, latestBehaviorReviews } from "@/lib/coaching/behavior";
import { repsQuery } from "@/lib/queries";
import { AddRepresentative } from "@/components/app/coaching/AddRepresentative";
import { RecordedOutcomes } from "@/components/app/coaching/RecordedOutcomes";
import { formatWhen } from "@/lib/coaching/calls";
import { ConfiguredLandscape, LiveMonitors } from "./LiveMonitors";
import { IntelligenceNav } from "../Intelligence";
import { FingerprintView } from "../visualizations";
import { landscapeFingerprint, landscapeQuery } from "@/lib/bylda-v2/landscape";
import { CanonicalPatterns } from "./CanonicalPatterns";

export function LiveIntelligence({
  home = false,
  buyers = false,
}: {
  home?: boolean;
  buyers?: boolean;
}) {
  const { service, go, sourceFilter } = useWorkspace(),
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
      <IntelligenceNav />
      <div className="b2-toolbar">
        <span className="b2-meta">SOURCE-BACKED INTELLIGENCE</span>
        <span className="b2-spacer" />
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
          {sourceFilter?.days ?? e.preferences.data?.history_days ?? 60} days ·{" "}
          {e.data?.runs.length ?? 0} latest retained analyses ·{" "}
          {e.disputes.data?.filter((d) => d.status !== "upheld").length ?? 0} disputed readings
          excluded.
        </p>
        <Notice>
          The five canonical axes use independently verified source opportunities. The broader
          behavioral assessments below are retained separately. Counts describe a detected sample,
          not exhaustive exposure or a performance ranking.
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
      {!buyers && <CanonicalPatterns />}
      {home && <LiveMonitors />}
    </>
  );
}

export function LivePeople() {
  const { service, go, location, sourceFilter } = useWorkspace(),
    c = service.context!,
    e = useLiveEvidence(),
    reps = useQuery(repsQuery(c.organizationId));
  const [compare, setCompare] = useState(location.view === "compare");
  const [otherId, setOtherId] = useState("");
  const [localDays, setLocalDays] = useState(30);
  const days = sourceFilter?.days ?? localDays,
    setDays = sourceFilter?.setDays ?? setLocalDays;
  const people = (reps.data ?? []).filter((r) => c.manager || r.id === c.representativeId);
  const person = people.find((r) => r.id === (location.id ?? sourceFilter?.repId)) ?? people[0];
  const others = people.filter((r) => r.id !== person?.id);
  const other = others.find((r) => r.id === otherId) ?? others[0];
  const profile = useQuery({
    ...landscapeQuery(c.organizationId, person?.id ?? null, days),
    enabled: !!person,
  });
  const comparison = useQuery({
    ...landscapeQuery(c.organizationId, other?.id ?? null, days),
    enabled: c.manager && compare && !!other,
  });
  const events = (e.summary?.usable ?? []).filter((x) => x.rep_id === person?.id),
    focus = events.find((x) => x.result === "concern" || x.result === "mixed");
  const calls = e.q.data?.calls.filter((x) => x.rep_id === person?.id) ?? [];
  return (
    <>
      <IntelligenceNav />
      <div className="b2-toolbar">
        <h1>{c.manager ? "People intelligence" : "My behavioral profile"}</h1>
        <span className="b2-meta">Current authorized source period</span>
        <span className="b2-spacer" />
        <select
          aria-label="Profile source period"
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
        >
          {[30, 60, 90].map((value) => (
            <option key={value} value={value}>
              Last {value} days
            </option>
          ))}
        </select>
        {c.manager && (
          <Action disabled={!person || !others.length} onClick={() => setCompare(true)}>
            Compare representatives
          </Action>
        )}
        <Go area="development">Development</Go>
      </div>
      {c.manager && (
        <AddRepresentative
          organizationId={c.organizationId}
          userId={c.userId}
          onCreated={(rep) => go("people", "dossier", rep.id)}
        />
      )}
      <div className="b2-people-layout">
        <nav className="b2-people-list" aria-label="Representatives">
          <QueryState pending={reps.isPending} error={reps.error} retry={reps.refetch}>
            {people.map((r) => (
              <button
                key={r.id}
                aria-current={person?.id === r.id ? "page" : undefined}
                onClick={() => go("people", "dossier", r.id)}
              >
                <strong>{r.name}</strong>
                <small>
                  {e.q.data?.calls.filter((x) => x.rep_id === r.id).length ?? "—"} calls in period
                </small>
              </button>
            ))}
          </QueryState>
        </nav>
        <div>
          <Section
            title={person?.name ?? "Representative profile"}
            meta="observed frequency, not a score"
          >
            <QueryState
              pending={profile.isPending && !!person}
              error={profile.error}
              retry={profile.refetch}
            >
              <FingerprintView values={landscapeFingerprint(profile.data)} />
            </QueryState>
          </Section>
          <Section title="Conversation coverage">
            <QueryState pending={e.pending} error={e.error} retry={e.retry}>
              <div className="b2-measurements">
                <div>
                  <strong>{calls.length}</strong>
                  <small>calls in source period</small>
                </div>
                <div>
                  <strong>
                    {e.q.data?.runs.filter((x) => x.rep_id === person?.id).length ?? 0}
                  </strong>
                  <small>retained analyses</small>
                </div>
                <div>
                  <strong>{events.length}</strong>
                  <small>eligible observations</small>
                </div>
              </div>
            </QueryState>
          </Section>
          <Section title="Observed behaviors">
            {e.summary?.families.map((f) => {
              const own = f.events.filter((x) => x.rep_id === person?.id);
              return (
                <div className="b2-list-row" key={f.family}>
                  <span>{BEHAVIOR_LABELS[f.family]}</span>
                  <span>
                    {own.length} source events · {new Set(own.map((x) => x.call_id)).size} calls
                  </span>
                </div>
              );
            })}
            <Notice>
              Unknown coverage stays unavailable. These observations do not rank representatives.
            </Notice>
          </Section>
        </div>
        <aside className="b2-inspector">
          <p className="b2-meta">DEVELOPMENT FOCUS</p>
          <h2 className="b2-editorial">
            {focus?.assessment.rep_behavior ?? "Let the evidence guide the next step."}
          </h2>
          <p>
            {focus?.assessment.interpretation ??
              "Review retained conversations before choosing a development objective."}
          </p>
          {focus && (
            <Action
              onClick={() => {
                const turn = focus.evidence.rep[0];
                go(
                  "call",
                  turn ? `source:${focus.run_id}:${turn.turn_id}` : undefined,
                  focus.call_id,
                );
              }}
            >
              Inspect source evidence
            </Action>
          )}
          <Section title="Development">
            <Go area="development" view="create">
              Plan an objective
            </Go>
            <Go area="intelligence" id={person?.id}>
              Inspect all observations
            </Go>
          </Section>
        </aside>
      </div>
      <CanonicalPatterns repId={person?.id} />
      <Modal
        title="Compare representatives"
        description="Compare authorized source evidence in the same period without ranking people."
        open={c.manager && compare}
        onClose={() => setCompare(false)}
      >
        <Field label="Compare with">
          <select value={other?.id ?? ""} onChange={(event) => setOtherId(event.target.value)}>
            {others.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.name}
              </option>
            ))}
          </select>
        </Field>
        <p className="b2-meta">Last {days} days · observed / eligible opportunities</p>
        <div className="b2-two-columns">
          {[
            { person, query: profile },
            { person: other, query: comparison },
          ].map(({ person: rep, query }) => (
            <Section
              key={rep?.id ?? "missing"}
              title={rep?.name ?? "Choose another representative"}
            >
              <QueryState
                pending={query.isPending && !!rep}
                error={query.error}
                retry={query.refetch}
              >
                <FingerprintView values={landscapeFingerprint(query.data)} />
                {query.data?.map((row) => (
                  <p className="b2-meta" key={row.behavior}>
                    {row.label}: {row.current.calls} calls · {row.limitation}
                  </p>
                ))}
              </QueryState>
            </Section>
          ))}
        </div>
        <Notice>
          Rates describe frequency. Open axes mean unavailable coverage; small or different samples
          do not establish a performance difference.
        </Notice>
      </Modal>
    </>
  );
}
