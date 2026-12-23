import { RepresentativeFilter } from "./WorkspaceScopeControls";
import { BehaviorIcon } from "../visualizations";
import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Modal, Notice, Section, Tabs } from "../primitives";
import { QueryState } from "./QueryState";
import { core, counts, prioritize, clean } from "@/lib/bylda-v2/coaching";
import { behaviorLabels } from "@/lib/bylda-v2/types";
import {
  canonicalProfilesQuery,
  canonicalJobActive,
  canonicalRunQuery,
  canonicalObservationsQuery,
} from "@/lib/bylda-v2/canonical";
import { ReviewFindings } from "./ReviewFindings";
import {
  callTitle,
  callOutcome,
  loadCoachingCallsPage,
  reviewOutcomesQuery,
  coachingCallQuery,
  formatDuration,
  formatWhen,
} from "@/lib/coaching/calls";
import { time } from "@/lib/bylda-v2/format";
import { repsQuery, rescoreCall } from "@/lib/queries";
import { BulkCallUpload } from "@/components/app/coaching/BulkCallUpload";
import { ScopedRecordedOutcomes } from "@/components/app/coaching/RecordedOutcomes";
import { AddRepresentative } from "@/components/app/coaching/AddRepresentative";
import { CallDetail, type DetailTab } from "@/components/app/coaching/CallDetail";
import { coachingProcessingState } from "../../../../supabase/functions/_shared/coaching/processing-state";
import { behaviorRunSourceQuery } from "@/lib/coaching/behavior";
import { resolveBehaviorSource, type CallSourceTarget } from "@/lib/coaching/source-navigation";

export function LiveCalls() {
  const { service, go, location, sourceFilter, callView } = useWorkspace(),
    c = service.context!;
  const importTrigger = useRef<HTMLButtonElement>(null);
  const [until, setUntil] = useState(() => new Date().toISOString());
  const behavior = core.find((k) => k === location.behavior);
  const rep = c.manager ? (location.repId ?? "") : (c.representativeId ?? "");
  const remembered =
    callView.current?.rep === rep && callView.current.lens === (behavior ?? "")
      ? callView.current
      : null;
  const [search, setSearch] = useState(location.q ?? remembered?.q ?? ""),
    [query, setQuery] = useState(search),
    [outcome, setOutcome] = useState(remembered?.outcome ?? ""),
    [order, setOrder] = useState(remembered?.sort ?? "Worth reviewing"),
    [queue, setQueue] = useState(remembered?.queue ?? "All calls"),
    [selected, setSelected] = useState(remembered?.selected ?? ""),
    [checked, setChecked] = useState<string[]>(remembered?.checked ?? []),
    [compare, setCompare] = useState(false),
    [importing, setImporting] = useState(location.view === "import");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    callView.current = {
      rep,
      q: search,
      outcome,
      sort: order,
      queue,
      selected,
      checked,
      lens: behavior ?? "",
      density: "Compact",
      filters: false,
    };
  }, [rep, search, outcome, order, queue, selected, checked, behavior, callView]);
  const scope = {
    organizationId: c.organizationId,
    repId: rep || null,
    since: new Date(Date.parse(until) - (sourceFilter?.days ?? 60) * 86400000).toISOString(),
    search: query,
    outcome: outcome || null,
    review: { until, behavior, result: queue, order },
  };
  const unavailable = !c.manager && !!location.repId && location.repId !== rep;
  const choices = useQuery({
    ...reviewOutcomesQuery(scope),
    enabled: !unavailable,
  });
  const q = useInfiniteQuery({
    queryKey: ["v2-calls", c.organizationId, scope],
    enabled: !unavailable,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => loadCoachingCallsPage(scope, pageParam, signal),
    getNextPageParam: (p) => p.nextOffset ?? undefined,
    refetchInterval: (state) =>
      state.state.data?.pages.some((p) =>
        p.calls.some((x) => {
          const progress = coachingProcessingState(x.coaching_stage, x.coaching_updated_at);
          return progress.processing && !progress.unconfirmed;
        }),
      )
        ? 10000
        : false,
  });
  const rows = q.data?.pages.flatMap((p) => p.calls) ?? [];
  const current = rows.find((x) => x.id === selected) ?? rows[0];
  const profiles = useQuery(
    canonicalProfilesQuery(c.organizationId, [...rows.map((x) => x.id), ...checked]),
  );
  const profile = (id: string) => profiles.data?.find((x) => x.callId === id);
  const sources = useInfiniteQuery(
    canonicalObservationsQuery(c.organizationId, {
      callIds: current ? [current.id] : [],
      revision: current ? profile(current.id)?.runId : null,
      behavior,
    }),
  );
  const active = current && canonicalJobActive(profile(current.id));
  const inProgress = active || (current && profile(current.id)?.reviewState === "processing");
  const moments = prioritize(sources.data?.pages.flatMap((p) => p.items) ?? [], behavior);
  const outcomes = [...new Set([outcome, ...(choices.data ?? [])].filter(Boolean))];
  useEffect(() => {
    setChecked([]);
  }, [query, outcome, behavior, rep, queue, sourceFilter?.days]);
  const compared = rows.filter((x) => checked.includes(x.id));
  if (unavailable) return <Empty title="Representative unavailable" />;
  const total = q.data?.pages[0]?.total;
  return (
    <>
      <div className="b2-toolbar b2-calls-toolbar">
        <select
          aria-label="Call source period"
          value={sourceFilter?.days ?? 60}
          onChange={(e) => sourceFilter?.setDays(Number(e.target.value))}
        >
          {[30, 60, 90].map((d) => (
            <option key={d} value={d}>
              Last {d} days
            </option>
          ))}
        </select>
        {c.manager && <RepresentativeFilter label="Representative" />}
        <select
          aria-label="Behavior"
          value={behavior ?? ""}
          onChange={(e) =>
            go("calls", undefined, undefined, { behavior: e.target.value || undefined })
          }
        >
          <option value="">All behaviors</option>
          {core.map((k) => (
            <option key={k} value={k}>
              {behaviorLabels[k]}
            </option>
          ))}
        </select>
        <select aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          <option value="">Any outcome</option>
          {outcomes.map((o) => (
            <option key={o} value={o}>
              {o.replaceAll("_", " ")}
            </option>
          ))}
        </select>
        <select aria-label="Call order" value={order} onChange={(e) => setOrder(e.target.value)}>
          {["Worth reviewing", "Newest", "Oldest"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <span className="b2-spacer" />
        <Action disabled={compared.length !== 2} onClick={() => setCompare(true)}>
          Compare ({compared.length}/2)
        </Action>
        <Action ref={importTrigger} onClick={() => setImporting(true)}>
          <img src="/figma/calls-upload.svg" alt="" width={14} height={14} />
          Import
        </Action>
      </div>
      <div className="b2-toolbar">
        <Tabs
          items={[
            "All calls",
            "Missed",
            "Done",
            "No chance",
            "Not enough evidence",
            "Processing",
            "Failed",
          ]}
          value={queue}
          onChange={setQueue}
        />
        <input
          type="search"
          className="b2-search"
          aria-label="Search calls"
          placeholder="Search calls…"
          maxLength={200}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Action onClick={() => setUntil(new Date().toISOString())}>Refresh</Action>
      </div>
      <QueryState
        pending={q.isPending}
        error={q.error || profiles.error}
        retry={() => {
          void q.refetch();
          void profiles.refetch();
        }}
      >
        <p className="b2-meta">
          {total ?? rows.length} {total === 1 ? "call" : "calls"}
          {behavior
            ? " · " +
              behaviorLabels[behavior] +
              " · Each call appears once, even when it has multiple chances."
            : ""}
        </p>
        {!rows.length ? (
          <Empty
            title="No calls match these filters"
            action={
              <Action
                onClick={() => {
                  setQueue("All calls");
                  setOutcome("");
                  setSearch("");
                  go("calls", undefined, undefined, { behavior: undefined, repId: undefined });
                }}
              >
                Clear filters
              </Action>
            }
          >
            Try a different period or import a call.
          </Empty>
        ) : (
          <div className="b2-library">
            <div>
              <div className="b2-table-scroll">
                <table className="b2-library-table">
                  <thead>
                    <tr>
                      {[
                        "Prospect",
                        "Rep",
                        "Date",
                        "Length",
                        "Outcome",
                        "Key finding",
                        "Review state",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => {
                      const reviewState = profile(x.id)?.reviewState;
                      const samples = profile(x.id)?.rows.filter(
                        (r) =>
                          r.behavior !== "premature" &&
                          (!behavior || behavior === r.behavior) &&
                          r.current.eligible,
                      );
                      const lead =
                        samples?.find((r) => r.current.observed < r.current.eligible) ??
                        samples?.[0];
                      const state = canonicalJobActive(profile(x.id))
                        ? "Processing"
                        : lead
                          ? lead.current.observed < lead.current.eligible
                            ? "Missed"
                            : "Done"
                          : reviewState === "complete"
                            ? "No chance"
                            : reviewState === "failed"
                              ? "Failed"
                              : reviewState === "processing"
                                ? "Processing"
                                : "Not enough evidence";
                      return (
                        <tr
                          key={x.id}
                          data-selected={x.id === current?.id}
                          onClick={() => setSelected(x.id)}
                        >
                          <td data-label="Prospect">
                            <div className="b2-call-name">
                              <input
                                type="checkbox"
                                aria-label={"Compare " + callTitle(x)}
                                checked={checked.includes(x.id)}
                                disabled={!checked.includes(x.id) && checked.length >= 2}
                                onChange={(e) =>
                                  setChecked(
                                    e.target.checked
                                      ? [...checked, x.id]
                                      : checked.filter((id) => id !== x.id),
                                  )
                                }
                              />
                              <button className="b2-text-button" onClick={() => setSelected(x.id)}>
                                {callTitle(x).startsWith("Call · ")
                                  ? "Call · " + x.repName
                                  : callTitle(x)}
                              </button>
                            </div>
                          </td>
                          <td data-label="Rep">{x.repName}</td>
                          <td data-label="Date">{formatWhen(x.started_at ?? x.created_at)}</td>
                          <td data-label="Length">{formatDuration(x.duration)}</td>
                          <td data-label="Outcome">{callOutcome(x)}</td>
                          <td data-label="Key finding">
                            {lead ? (
                              <span className="b2-key-finding">
                                <BehaviorIcon behavior={lead.behavior} />
                                <span>
                                  {behaviorLabels[lead.behavior]} ·{" "}
                                  <span className="b2-meta">{counts(lead.current)}</span>
                                </span>
                              </span>
                            ) : profiles.isPending ? (
                              "Checking…"
                            ) : (
                              "—"
                            )}
                          </td>
                          <td data-label="Review state">
                            <Go area="call" id={x.id}>
                              {profiles.isPending ? "Checking…" : state}
                            </Go>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {q.hasNextPage && (
                <Action onClick={() => void q.fetchNextPage()}>Load more calls</Action>
              )}
              {!!checked.length && <Action onClick={() => setChecked([])}>Clear selection</Action>}
            </div>
            {current && (
              <aside className="b2-audit-panel b2-call-preview">
                <p className="b2-meta">CONVERSATION INTELLIGENCE</p>
                <h1>{callTitle(current)}</h1>
                <p className="b2-meta">
                  {[
                    current.repName,
                    !callTitle(current).startsWith("Call · ") &&
                      formatWhen(current.started_at ?? current.created_at),
                    current.duration && formatDuration(current.duration),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p>{callOutcome(current)}</p>
                <div className="b2-actions">
                  <Action primary onClick={() => go("call", undefined, current.id)}>
                    Open call review
                  </Action>
                  <Go area="call" view="transcript" id={current.id}>
                    Read transcript
                  </Go>
                </div>
                <Section title="Why review this call?">
                  <QueryState
                    pending={sources.isPending}
                    error={sources.error}
                    retry={sources.refetch}
                  >
                    {active && moments.length > 0 && (
                      <Notice>
                        New analysis is in progress. These findings are from the previous review.
                      </Notice>
                    )}
                    {moments[0] && (
                      <div className="b2-selected-finding">
                        <h3 data-behavior={moments[0].behavior_key}>
                          <BehaviorIcon behavior={moments[0].behavior_key} />{" "}
                          {behaviorLabels[moments[0].behavior_key]}
                        </h3>
                        <p className="b2-short-reason">{clean(moments[0].explanation)}</p>
                        <h3>Key moments</h3>
                      </div>
                    )}
                    {moments.slice(0, 3).map((item) => (
                      <div className="b2-moment" key={item.id}>
                        <Go
                          area="call"
                          view={
                            "canonical:" +
                            item.run_id +
                            ":" +
                            (item.evidence.rep[0]?.turn_id ?? item.anchor)
                          }
                          id={item.call_id}
                        >
                          {time(item.evidence.rep[0]?.start_s ?? null)} ·{" "}
                          {behaviorLabels[item.behavior_key]} · {item.observed ? "Done" : "Missed"}
                        </Go>
                      </div>
                    ))}
                    {!moments.length && (
                      <p>
                        {inProgress
                          ? "Analysis is in progress"
                          : profile(current.id)?.reviewState === "complete"
                            ? "This behavior didn’t come up."
                            : "No verified finding available yet."}
                      </p>
                    )}
                  </QueryState>
                </Section>
              </aside>
            )}
          </div>
        )}
      </QueryState>
      <Modal
        title="Import conversations"
        description="Upload recordings or TXT transcripts."
        open={importing}
        returnFocus={importTrigger}
        onClose={() => setImporting(false)}
      >
        <LiveImport onImported={() => setUntil(new Date().toISOString())} />
      </Modal>
      <Modal
        title="Compare calls"
        description="Done out of total chances on each call."
        open={compare}
        onClose={() => setCompare(false)}
      >
        <div className="b2-two-columns">
          {compared.map((x) => (
            <Section key={x.id} title={callTitle(x)}>
              <p>
                {x.repName} · {callOutcome(x)}
              </p>
              {profile(x.id)
                ?.rows.filter((r) => r.behavior !== "premature")
                .map((r) => (
                  <p key={r.behavior}>
                    {behaviorLabels[r.behavior]} · {counts(r.current)}
                  </p>
                ))}
              <Go area="call" id={x.id}>
                Review call
              </Go>
            </Section>
          ))}
        </div>
      </Modal>
    </>
  );
}
function LiveImport({ onImported }: { onImported: () => void }) {
  const { service, sourceFilter } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const reps = useQuery(repsQuery(c.organizationId)),
    [selected, setSelected] = useState(
      (c.manager ? sourceFilter?.repId : c.representativeId) ?? "",
    );
  const rep = reps.data?.find((r) => r.id === selected);
  return (
    <>
      <QueryState pending={reps.isPending} error={reps.error} retry={reps.refetch}>
        {c.manager && (
          <AddRepresentative
            organizationId={c.organizationId}
            userId={c.userId}
            onCreated={(rep) => setSelected(rep.id)}
          />
        )}
        {c.manager && (
          <Field label="Assign recordings to">
            <select value={selected} onChange={(e) => setSelected(e.target.value)}>
              <option value="">Choose a representative</option>
              {reps.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {rep ? (
          <BulkCallUpload
            key={`${c.organizationId}:${c.userId}:${rep.id}`}
            organizationId={c.organizationId}
            userId={c.userId}
            repId={rep.id}
            repName={rep.name}
            personal={!c.manager}
            onImported={() => {
              onImported();
              void qc.invalidateQueries({ queryKey: ["v2-calls"] });
              void qc.invalidateQueries({ queryKey: ["canonical-explorer"] });
            }}
          />
        ) : (
          <Notice>Choose a representative or add a new one to upload recordings.</Notice>
        )}
      </QueryState>
    </>
  );
}

export function LiveCallReview() {
  const { service, location, go } = useWorkspace(),
    c = service.context!;
  const qc = useQueryClient(),
    q = useQuery({
      ...coachingCallQuery(
        c.organizationId,
        location.id ?? null,
        c.manager ? undefined : (c.representativeId ?? undefined),
      ),
      refetchInterval: (state) =>
        !coachingProcessingState(
          state.state.data?.coaching_stage,
          state.state.data?.coaching_updated_at,
        ).canRetry
          ? 10000
          : false,
    });
  const shareRequested = location.view?.startsWith("share:canonical:") ?? false;
  const sourceView = shareRequested ? location.view?.slice("share:".length) : location.view;
  const tab: DetailTab = /^(source|canonical):/.test(sourceView ?? "")
    ? "transcript"
    : sourceView === "transcript" || sourceView === "methodology" || sourceView === "notes"
      ? sourceView
      : "summary";
  const setTab = (next: DetailTab) =>
    go("call", next === "summary" ? undefined : next, location.id);
  const currentProfile = useQuery({
    ...canonicalProfilesQuery(c.organizationId, location.id ? [location.id] : []),
    refetchOnMount: "always",
  });
  const active = canonicalJobActive(currentProfile.data?.[0]);
  const reviewState = currentProfile.data?.[0]?.reviewState;
  const hasReview = reviewState === "complete" || reviewState === "partial";
  // A separate summary job may have failed. Its status does not describe this review.
  const call =
    q.data &&
    (active || hasReview || currentProfile.isPending || sourceView?.startsWith("canonical:"))
      ? { ...q.data, coaching_stage: null, coaching_error: null }
      : q.data;
  const source = /^source:([^:]+):(\d+)$/.exec(sourceView ?? "");
  const canonicalSource = /^canonical:([^:]+):(\d+)$/.exec(sourceView ?? "");
  const canonicalRetained = useQuery(
    canonicalRunQuery(c.organizationId, call?.id ?? "", canonicalSource?.[1] ?? null),
  );
  const canonicalSnapshot = canonicalRetained.data?.source_snapshot;
  const canonicalTurn = canonicalSnapshot?.resolved_turns.find(
    (turn) => turn.turn_id === Number(canonicalSource?.[2]),
  );
  const runId = canonicalSource
    ? null
    : (source?.[1] ?? call?.insight?.vertical_insights?.behavior_analysis?.run_id ?? null);
  const target: CallSourceTarget | null =
    call && runId
      ? {
          organizationId: c.organizationId,
          repId: call.rep_id,
          callId: call.id,
          startSeconds: null,
          source: { kind: "behavior", runId, ...(source ? { turnId: Number(source[2]) } : {}) },
        }
      : null;
  const retained = useQuery(behaviorRunSourceQuery(target));
  const resolution = target ? resolveBehaviorSource(target, retained.data ?? null) : null;
  return (
    <>
      <Go area="calls">Back to calls</Go>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {!call ? (
          <Empty title="Conversation unavailable" />
        ) : (
          <>
            {canonicalSource ? (
              <Section title="Selected exchange">
                <QueryState
                  pending={canonicalRetained.isPending}
                  error={canonicalRetained.error}
                  retry={canonicalRetained.refetch}
                >
                  {canonicalTurn ? (
                    <blockquote>
                      {canonicalTurn.speaker === "rep"
                        ? "Rep"
                        : canonicalTurn.speaker === "customer"
                          ? "Buyer"
                          : "Speaker"}
                      : {canonicalTurn.text}
                    </blockquote>
                  ) : (
                    <Notice tone="warning">
                      The requested source turn is unavailable. No replacement turn was selected.
                    </Notice>
                  )}
                  {canonicalTurn && (
                    <p className="b2-meta">This transcript matches the selected exchange.</p>
                  )}
                </QueryState>
              </Section>
            ) : null}
            {active && (
              <Notice>
                New analysis is in progress.{" "}
                {hasReview
                  ? "Retained evidence stays visible from the previous review until the new result is ready."
                  : "Findings will appear when the review finishes."}
              </Notice>
            )}
            <CallDetail
              presentation="workspace"
              workspaceSource={canonicalSource ? "canonical" : "source"}
              openShare={shareRequested && !!canonicalTurn}
              key={`${call.id}:${canonicalSource?.[1] ?? runId ?? "legacy"}`}
              call={
                canonicalSource
                  ? {
                      ...call,

                      transcript: canonicalSnapshot?.transcript_text ?? null,
                      segments: [],
                      audio_path:
                        canonicalSnapshot?.audio_path === call.audio_path ? call.audio_path : null,
                      recording_url: null,
                    }
                  : call
              }
              tab={tab}
              onTab={setTab}
              behaviorSupplement={
                <>
                  <ScopedRecordedOutcomes
                    organizationId={c.organizationId}
                    repId={c.manager ? call.rep_id : c.representativeId}
                    callId={call.id}
                  />
                  <ReviewFindings call={call} />
                </>
              }
              canAssign={c.manager}
              onReanalyze={
                c.manager &&
                !active &&
                !currentProfile.isFetching &&
                !currentProfile.isPending &&
                !currentProfile.isError
                  ? async (id) => {
                      await rescoreCall(id);
                      await qc.invalidateQueries({
                        queryKey: ["canonical-call-profiles", c.organizationId],
                      });
                      await qc.invalidateQueries({ queryKey: ["coaching-call", c.organizationId] });
                    }
                  : undefined
              }
              sourceState={
                canonicalSource
                  ? canonicalRetained.isPending
                    ? "loading"
                    : canonicalSnapshot
                      ? "ready"
                      : "unavailable"
                  : runId
                    ? retained.isPending
                      ? "loading"
                      : retained.error || resolution?.status !== "available"
                        ? "unavailable"
                        : "ready"
                    : "legacy"
              }
              sourceTurns={
                canonicalSource
                  ? (canonicalSnapshot?.resolved_turns ?? null)
                  : resolution?.status === "available"
                    ? resolution.turns
                    : null
              }
              sourceStructuredTurns={
                resolution?.status === "available"
                  ? retained.data?.source_snapshot.structured_turns
                  : null
              }
              sourceAnalysis={resolution?.status === "available" ? retained.data?.analysis : null}
              sourceRunId={
                canonicalSource
                  ? (canonicalRetained.data?.id ?? null)
                  : resolution?.status === "available"
                    ? runId
                    : null
              }
              highlightedTurnId={
                canonicalSource
                  ? (canonicalTurn?.turn_id ?? null)
                  : resolution?.status === "available"
                    ? resolution.highlightedTurnId
                    : null
              }
              seekSeconds={
                canonicalSource
                  ? (canonicalTurn?.start_s ?? null)
                  : resolution?.status === "available"
                    ? resolution.seekSeconds
                    : null
              }
            />
            {retained.error && (
              <Notice tone="warning">
                Retained evidence could not load.{" "}
                <Action onClick={() => void retained.refetch()}>Retry source</Action>
              </Notice>
            )}
          </>
        )}
      </QueryState>
    </>
  );
}
