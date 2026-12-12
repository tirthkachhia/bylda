import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Modal, Notice, Section, Tabs } from "../primitives";
import { QueryState } from "./QueryState";
import { EvidenceTimeline, FingerprintView, FingerprintGlyph } from "../visualizations";
import { behaviorLabels, type EvidenceReference } from "@/lib/bylda-v2/types";
import type { BehaviorAnalysis } from "@/lib/coaching/types";
import { landscapeFingerprint } from "@/lib/bylda-v2/landscape";
import {
  canonicalProfilesQuery,
  canonicalRunQuery,
  canonicalExplorerQuery,
} from "@/lib/bylda-v2/canonical";
import { CanonicalCallAnalysis } from "./CanonicalPatterns";
import { CanonicalPatterns } from "./PatternGroups";
import {
  type CoachingCall,
  loadCoachingCallsPage,
  coachingCallQuery,
  formatDuration,
  formatWhen,
} from "@/lib/coaching/calls";
import { repsQuery, rescoreCall } from "@/lib/queries";
import { BulkCallUpload } from "@/components/app/coaching/BulkCallUpload";
import { AddRepresentative } from "@/components/app/coaching/AddRepresentative";
import { CallDetail, type DetailTab } from "@/components/app/coaching/CallDetail";
import { coachingProcessingState } from "../../../../supabase/functions/_shared/coaching/processing-state";
import { behaviorRunSourceQuery, behaviorEventsQuery } from "@/lib/coaching/behavior";
import { resolveBehaviorSource, type CallSourceTarget } from "@/lib/coaching/source-navigation";
import {
  disputesQuery,
  openDispute,
  resolveDispute,
  type BehaviorDispute,
} from "@/lib/coaching/disputes";

const callTitle = (x: { company: string; contactName: string }) =>
  x.company !== "No company" ? x.company : x.contactName;
function callEvents(call: CoachingCall) {
  const analysis = call.insight?.vertical_insights?.behavior_analysis as
    | BehaviorAnalysis
    | undefined;
  return analysis?.coverage?.complete && Array.isArray(analysis.events) ? analysis.events : [];
}
function callSequence(call: CoachingCall): EvidenceReference[] {
  const turns = callEvents(call).flatMap((event) => [
    ...(event.rep_evidence ?? []).slice(0, 1),
    ...(event.buyer_evidence ?? []).slice(0, 1),
  ]);
  return [...new Map(turns.map((turn) => [turn.turn_id, turn])).values()]
    .sort((a, b) => a.turn_id - b.turn_id)
    .flatMap((turn) =>
      turn.start_s != null &&
      Number.isFinite(turn.start_s) &&
      turn.start_s >= 0 &&
      (turn.speaker === "rep" || turn.speaker === "customer")
        ? [
            {
              id: String(turn.turn_id),
              conversationId: call.id,
              start: turn.start_s,
              end: Math.max(turn.start_s, turn.end_s ?? turn.start_s),
              speaker: turn.speaker === "rep" ? ("representative" as const) : ("buyer" as const),
              summary: turn.text,
              kind: "verbatim" as const,
              available: true,
            },
          ]
        : [],
    );
}

function findingPreview(call: CoachingCall) {
  const progress = coachingProcessingState(call.coaching_stage, call.coaching_updated_at);
  const lead =
    progress.processing || ["failed", "analysis_failed"].includes(call.coaching_stage ?? "")
      ? callFinding(call)
      : callEvents(call)[0]?.rep_behavior || callFinding(call);
  return lead.length > 120 ? `${lead.slice(0, 117).replace(/\s+\S*$/, "")}…` : lead;
}
const callFinding = (
  x: Pick<CoachingCall, "coaching_stage" | "coaching_updated_at" | "insight">,
) => {
  const progress = coachingProcessingState(x.coaching_stage, x.coaching_updated_at);
  if (["failed", "analysis_failed"].includes(x.coaching_stage ?? ""))
    return "Analysis failed. Open the conversation to inspect sources or retry.";
  if (progress.processing)
    return progress.unconfirmed
      ? "Earlier analysis has no recent progress confirmation. Open the saved source to retry."
      : "Analysis is in progress. Retained sources remain available for review.";
  return x.insight?.summary ?? "No current analysis is available for this conversation.";
};
export function LiveCalls() {
  const { service, go, location, callView, sourceFilter } = useWorkspace(),
    c = service.context!;
  const [sourceUntil, setSourceUntil] = useState(() => new Date().toISOString());
  const fingerprintTrigger = useRef<HTMLButtonElement | null>(null);
  const [search, setSearch] = useState(location.q ?? callView.current?.q ?? ""),
    [query, setQuery] = useState(search),
    [rep, setRep] = useState(location.repId ?? callView.current?.rep ?? ""),
    [outcome, setOutcome] = useState(callView.current?.outcome ?? ""),
    [oldest, setOldest] = useState(callView.current?.sort === "oldest"),
    [density, setDensity] = useState(callView.current?.density ?? "Compact"),
    [selected, setSelected] = useState(callView.current?.selected ?? ""),
    [checked, setChecked] = useState<string[]>(callView.current?.checked ?? []),
    [lens, setLens] = useState(
      ["Table", "Fingerprints", "Patterns"].includes(location.view ?? "")
        ? location.view!
        : (callView.current?.lens ?? "Table"),
    ),
    [queue, setQueue] = useState(callView.current?.queue ?? "All calls"),
    [filters, setFilters] = useState(callView.current?.filters ?? false),
    [importing, setImporting] = useState(location.view === "import"),
    [compare, setCompare] = useState(false);
  const [selecting, setSelecting] = useState(false);
  useEffect(() => {
    if (location.q !== undefined) {
      setSearch(location.q);
      setQuery(location.q);
    }
    if (location.repId !== undefined) setRep(location.repId);
  }, [location.q, location.repId]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    callView.current = {
      q: search,
      rep,
      outcome,
      queue,
      sort: oldest ? "oldest" : "newest",
      density,
      selected,
      checked,
      filters,
      lens,
    };
  }, [search, rep, outcome, queue, oldest, density, selected, checked, filters, lens, callView]);
  const scope = {
    organizationId: c.organizationId,
    repId: c.manager ? rep || null : c.representativeId,
    since: new Date(Date.parse(sourceUntil) - (sourceFilter?.days ?? 60) * 86400000).toISOString(),
    search: query,
    outcome: outcome || null,
    oldestFirst: oldest,
  };
  const requestedRepUnavailable =
    !c.manager && Boolean(location.repId && location.repId !== c.representativeId);
  const q = useInfiniteQuery({
    queryKey: ["v2-calls", scope],
    enabled: !requestedRepUnavailable,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => loadCoachingCallsPage(scope, pageParam, signal),
    getNextPageParam: (page) => page.nextOffset ?? undefined,
    refetchInterval: (state) =>
      state.state.data?.pages.some((p) =>
        p.calls.some((x) =>
          ["queued", "transcribing", "transcribed", "scoring", "analyzing"].includes(
            x.coaching_stage ?? "",
          ),
        ),
      )
        ? 10000
        : false,
  });
  const reps = useQuery(repsQuery(c.organizationId));
  const calls = [
    ...new Map((q.data?.pages.flatMap((p) => p.calls) ?? []).map((x) => [x.id, x])).values(),
  ];
  const rows = calls.filter((x) =>
    queue === "Failed"
      ? ["failed", "analysis_failed"].includes(x.coaching_stage ?? "")
      : queue === "Processing"
        ? ["queued", "transcribing", "transcribed", "scoring", "analyzing"].includes(
            x.coaching_stage ?? "",
          )
        : true,
  );
  const current = selected ? rows.find((x) => x.id === selected) : rows[0];
  const comparisonA = useQuery(
    coachingCallQuery(
      c.organizationId,
      compare ? (checked[0] ?? null) : null,
      c.manager ? undefined : (c.representativeId ?? undefined),
    ),
  );
  const comparisonB = useQuery(
    coachingCallQuery(
      c.organizationId,
      compare ? (checked[1] ?? null) : null,
      c.manager ? undefined : (c.representativeId ?? undefined),
    ),
  );
  const comparedCalls = [comparisonA.data, comparisonB.data].filter((x): x is CoachingCall => !!x);
  const canonical = useQuery({
    ...canonicalProfilesQuery(c.organizationId, [
      ...rows.map((call) => call.id),
      ...(compare ? checked : []),
    ]),
    enabled: (rows.length > 0 && lens === "Fingerprints") || (compare && checked.length === 2),
  });
  const explorerScope = {
    until: sourceUntil,
    days: sourceFilter?.days ?? 60,
    repId: scope.repId,
    search: query,
    outcome: outcome || null,
    ...(queue !== "All calls" ? { callIds: rows.map((x) => x.id) } : {}),
  };
  const cohort = useQuery({
    ...canonicalExplorerQuery(c.organizationId, explorerScope),
    enabled: lens !== "Patterns" && !requestedRepUnavailable,
  });
  const focus = cohort.data?.rows.find((row) => row.recurring);
  const showSelection = selecting || checked.length > 0;
  const processing = calls.filter(
    (call) => coachingProcessingState(call.coaching_stage, call.coaching_updated_at).processing,
  ).length;
  const comparisonFingerprint = landscapeFingerprint(cohort.data?.rows);
  const outcomes = [
    ...new Set([outcome, ...calls.map((x) => x.disposition)].filter((x): x is string => !!x)),
  ];
  const clear = () => {
    setSearch("");
    setQuery("");
    setRep("");
    setOutcome("");
    setQueue("All calls");
  };
  if (requestedRepUnavailable)
    return (
      <Empty title="Representative unavailable" action={<Go area="calls">View your calls</Go>} />
    );
  return (
    <>
      <div className="b2-toolbar b2-calls-toolbar">
        <Tabs items={["Table", "Fingerprints", "Patterns"]} value={lens} onChange={setLens} />
        {sourceFilter && (
          <select
            aria-label="Call source period"
            value={sourceFilter.days}
            onChange={(event) => sourceFilter.setDays(Number(event.target.value))}
          >
            {[30, 60, 90].map((days) => (
              <option key={days} value={days}>
                Last {days} days
              </option>
            ))}
          </select>
        )}
        {c.manager && (
          <select aria-label="Representative" value={rep} onChange={(e) => setRep(e.target.value)}>
            <option value="">All representatives</option>
            {reps.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
        <select aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          <option value="">Any outcome</option>
          {outcomes.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <Action onClick={() => setFilters((v) => !v)}>
          <img src="/figma/calls-filter.svg" alt="" width={12} height={12} />
          More filters
        </Action>
        <span className="b2-spacer" />
        {processing > 0 && (
          <Action
            onClick={() => {
              setLens("Table");
              setQueue("Processing");
            }}
          >
            <img src="/figma/calls-clock.svg" alt="" width={12} height={12} />
            {processing} processing
          </Action>
        )}
        <Action onClick={() => setImporting(true)}>
          <img src="/figma/calls-upload.svg" alt="" width={14} height={14} />
          Import
        </Action>
      </div>
      <div className="b2-toolbar b2-call-search-row">
        <input
          className="b2-search"
          type="search"
          aria-label="Search all authorized conversations"
          placeholder="Search conversations…"
          maxLength={200}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Action
          onClick={() => {
            setSourceUntil(new Date().toISOString());
            void q.refetch();
          }}
        >
          Refresh
        </Action>
      </div>
      {filters && (
        <div className="b2-toolbar b2-filter-panel">
          <Field label="Call order">
            <select
              value={oldest ? "oldest" : "newest"}
              onChange={(e) => setOldest(e.target.value === "oldest")}
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </Field>
          <Field label="Density">
            <select value={density} onChange={(e) => setDensity(e.target.value)}>
              {["Compact", "Comfortable", "Technical"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          <Action onClick={clear}>Clear filters</Action>
        </div>
      )}
      {lens === "Table" && focus && (
        <section className="b2-call-review-focus">
          <div>
            <p className="b2-meta">REVIEW FOCUS</p>
            <h2>{behaviorLabels[focus.behavior]}</h2>
            <p className="b2-secondary">
              {focus.current.observed} observations across {focus.observedCalls} conversations
            </p>
          </div>
          <Action onClick={() => setLens("Patterns")}>Investigate patterns →</Action>
        </section>
      )}
      <div className={`b2-calls-layout ${lens !== "Table" ? "b2-calls-exploration" : ""}`}>
        <div>
          {lens === "Table" && (
            <div className="b2-toolbar b2-call-collection">
              <Tabs
                items={["All calls", "Processing", "Failed"]}
                value={queue}
                onChange={setQueue}
                label="Call collection"
              />
              <Action
                onClick={() => {
                  setSelecting(!showSelection);
                  if (showSelection) setChecked([]);
                }}
              >
                {showSelection ? "Done selecting" : "Select"}
              </Action>
            </div>
          )}
          <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
            <p className="b2-meta">
              {rows.length} loaded conversations · {q.data?.pages[0].total ?? "Unknown"} matching
              calls in the library
              {queue !== "All calls" ? " · status filter applies to loaded calls" : ""}
            </p>
            {!!checked.length && (
              <div className="b2-toolbar">
                <span>{checked.length} selected</span>
                <Action disabled={checked.length !== 2} onClick={() => setCompare(true)}>
                  Compare two calls
                </Action>
                <Action onClick={() => setChecked([])}>Clear selection</Action>
              </div>
            )}
            {!rows.length ? (
              <Empty
                title="No matching conversations"
                action={<Action onClick={clear}>Clear filters</Action>}
              />
            ) : lens === "Table" ? (
              <div className="b2-table-scroll">
                <table
                  className={`b2-calls-table b2-live-calls-table b2-density-${density.toLowerCase()}`}
                >
                  <thead>
                    <tr>
                      {showSelection && (
                        <th>
                          <input
                            type="checkbox"
                            aria-label="Select all visible conversations"
                            checked={rows.every((x) => checked.includes(x.id))}
                            onChange={(e) =>
                              setChecked(e.target.checked ? rows.map((x) => x.id) : [])
                            }
                          />
                        </th>
                      )}
                      <th>Conversation</th>
                      <th>Finding</th>
                      <th className="b2-hide-small">Sequence · R / B</th>
                      <th>Representative</th>
                      <th>Outcome</th>
                      {density === "Technical" && <th>Source ID / status</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => (
                      <tr key={x.id} aria-selected={current?.id === x.id}>
                        {showSelection && (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${callTitle(x)}`}
                              checked={checked.includes(x.id)}
                              onChange={(e) =>
                                setChecked((v) =>
                                  e.target.checked ? [...v, x.id] : v.filter((id) => id !== x.id),
                                )
                              }
                            />
                          </td>
                        )}
                        <td>
                          <button className="b2-text-button" onClick={() => setSelected(x.id)}>
                            {callTitle(x)}
                          </button>
                        </td>
                        <td>
                          <span className="b2-call-finding-preview">{findingPreview(x)}</span>
                        </td>
                        <td className="b2-hide-small">
                          <EvidenceTimeline
                            evidence={callSequence(x)}
                            onSelect={() => setSelected(x.id)}
                          />
                        </td>
                        <td>{x.repName ?? "Unassigned"}</td>
                        <td>{x.disposition ?? "—"}</td>
                        {density === "Technical" && (
                          <td className="b2-meta">
                            {x.id} / {x.coaching_stage ?? "unknown"}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : lens === "Fingerprints" ? (
              <>
                <p className="b2-meta b2-chart-caption">
                  Shape = discovery, clarification, listening, premature, next step · dashed =
                  matching cohort rate · open axis = not measured · frequency, not a score
                </p>
                <QueryState
                  pending={canonical.isPending}
                  error={canonical.error}
                  retry={canonical.refetch}
                >
                  <div className="b2-fingerprint-list">
                    {rows.map((x) => (
                      <button
                        key={x.id}
                        className="b2-fingerprint-item"
                        aria-pressed={selected === x.id}
                        onClick={(event) => {
                          fingerprintTrigger.current = event.currentTarget;
                          setSelected(x.id);
                        }}
                      >
                        <FingerprintGlyph
                          values={landscapeFingerprint(
                            canonical.data?.find((profile) => profile.callId === x.id)?.rows,
                          )}
                          comparison={cohort.data ? comparisonFingerprint : undefined}
                        />
                        <span className="b2-fingerprint-description">
                          <strong>{callTitle(x)}</strong>
                          <small className="b2-meta">
                            {x.repName} · {formatWhen(x.started_at ?? x.created_at)} ·{" "}
                            {formatDuration(x.duration)}
                          </small>
                          <span className="b2-fingerprint-finding">
                            {cohort.data?.rows
                              .flatMap((row) => row.examples)
                              .find((example) => example.id === x.id)?.opportunity ??
                              (canonical.data?.find((profile) => profile.callId === x.id)
                                ?.status === "completed"
                                ? "Inspect the verified behavior counts"
                                : "Canonical source analysis unavailable")}
                          </span>
                          <small className="b2-meta">
                            {x.disposition ?? "Outcome unavailable"}
                          </small>
                        </span>
                      </button>
                    ))}
                  </div>
                </QueryState>
              </>
            ) : (
              <CanonicalPatterns {...explorerScope} />
            )}
            {q.hasNextPage && (
              <Action disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                {q.isFetchingNextPage ? "Loading…" : "Load more conversations"}
              </Action>
            )}
          </QueryState>
        </div>
        {(lens === "Table" || !!selected) && (
          <aside
            className="b2-inspector"
            aria-label="Selected conversation"
            onKeyDown={(event) => {
              if (event.key === "Escape" && lens !== "Table") {
                event.stopPropagation();
                setSelected("");
                fingerprintTrigger.current?.focus();
              }
            }}
          >
            {lens !== "Table" && (
              <Action
                onClick={() => {
                  setSelected("");
                  fingerprintTrigger.current?.focus();
                }}
              >
                Close inspector
              </Action>
            )}
            <p className="b2-meta">CONVERSATION INTELLIGENCE · Selected</p>
            {current ? (
              <>
                <h1>{callTitle(current)}</h1>
                {lens !== "Table" && (
                  <FingerprintView
                    variant="polygon"
                    values={landscapeFingerprint(
                      canonical.data?.find((profile) => profile.callId === current.id)?.rows,
                    )}
                    comparison={cohort.data ? comparisonFingerprint : undefined}
                  />
                )}
                <p className="b2-meta">
                  {current.repName} · {formatWhen(current.started_at ?? current.created_at)} ·{" "}
                  {formatDuration(current.duration)} ·{" "}
                  {current.disposition ?? "Outcome unavailable"}
                </p>
                <Section title="Why review this call?">
                  <p>{findingPreview(current)}</p>
                </Section>
                {lens === "Table" && callSequence(current).length > 0 && (
                  <Section title="Key moments · evidence zoom">
                    <EvidenceTimeline
                      evidence={callSequence(current)}
                      onSelect={(seconds) => {
                        const evidence = callSequence(current).find(
                          (turn) => turn.start === seconds,
                        );
                        const runId = current.insight?.vertical_insights?.behavior_analysis?.run_id;
                        go(
                          "call",
                          evidence && runId ? `source:${runId}:${evidence.id}` : "analysis",
                          current.id,
                        );
                      }}
                    />
                  </Section>
                )}
                <Section title="Source status">
                  {lens !== "Table" && (
                    <p>
                      Canonical fingerprint metrics:{" "}
                      {canonical.data?.find((profile) => profile.callId === current.id)?.status ??
                        "not analyzed"}
                      .
                    </p>
                  )}
                  <p>
                    Broader conversation assessment: {current.coaching_stage ?? "state unavailable"}
                    .
                  </p>
                  {current.coaching_error && (
                    <Notice tone="warning">
                      Processing failed. Open the conversation to inspect available sources and
                      retry.
                    </Notice>
                  )}
                  <p>
                    {current.transcript ? "Transcript available" : "Transcript unavailable"} ·{" "}
                    {current.audio_path || current.recording_url
                      ? "Recording source present"
                      : "Recording unavailable"}
                  </p>
                </Section>
                <div className="b2-actions">
                  <Action primary onClick={() => go("call", undefined, current.id)}>
                    Open call review
                  </Action>
                  <Action onClick={() => go("call", "transcript", current.id)}>
                    Read transcript
                  </Action>
                </div>
              </>
            ) : (
              <Notice>Select a conversation to inspect its evidence.</Notice>
            )}
          </aside>
        )}
      </div>
      <Modal
        title="Import conversations"
        description="Upload recordings or TXT transcripts through the existing secure importer."
        open={importing}
        onClose={() => setImporting(false)}
      >
        <LiveImport onImported={() => setSourceUntil(new Date().toISOString())} />
      </Modal>
      <Modal
        title="Compare conversations"
        description="Compare the saved summaries and original sources. No performance score is inferred."
        open={compare}
        onClose={() => setCompare(false)}
      >
        <QueryState
          pending={comparisonA.isPending || comparisonB.isPending || canonical.isPending}
          error={comparisonA.error || comparisonB.error || canonical.error}
          retry={() => {
            void comparisonA.refetch();
            void comparisonB.refetch();
            void canonical.refetch();
          }}
        >
          {comparedCalls.length !== 2 ? (
            <Notice>
              One of the selected conversations is no longer available in your workspace.
            </Notice>
          ) : (
            <div className="b2-two-columns">
              {comparedCalls.map((x) => (
                <Section key={x.id} title={callTitle(x)}>
                  <FingerprintView
                    variant="polygon"
                    values={landscapeFingerprint(
                      canonical.data?.find((profile) => profile.callId === x.id)?.rows,
                    )}
                    compact
                  />
                  <p>{callFinding(x)}</p>
                  <p>
                    {x.repName} · {x.disposition ?? "Outcome unavailable"}
                  </p>
                  <Go area="call" id={x.id}>
                    Inspect source
                  </Go>
                </Section>
              ))}
            </div>
          )}
        </QueryState>
      </Modal>
    </>
  );
}
function LiveImport({ onImported }: { onImported: () => void }) {
  const { service } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const reps = useQuery(repsQuery(c.organizationId)),
    [selected, setSelected] = useState(c.representativeId ?? "");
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
            key={rep.id}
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
          <Notice>Choose an authorized representative before uploading.</Notice>
        )}
      </QueryState>
    </>
  );
}

export function LiveCallReview() {
  const { service, location } = useWorkspace(),
    c = service.context!;
  const qc = useQueryClient(),
    q = useQuery({
      ...coachingCallQuery(
        c.organizationId,
        location.id ?? null,
        c.manager ? undefined : (c.representativeId ?? undefined),
      ),
      refetchInterval: (state) =>
        ["queued", "transcribing", "transcribed", "scoring", "analyzing"].includes(
          state.state.data?.coaching_stage ?? "",
        )
          ? 10000
          : false,
    });
  const shareRequested = location.view?.startsWith("share:canonical:") ?? false;
  const sourceView = shareRequested ? location.view?.slice("share:".length) : location.view;
  const [tab, setTab] = useState<DetailTab>(
    /^(source|canonical):/.test(sourceView ?? "")
      ? "transcript"
      : location.view === "transcript" ||
          location.view === "analysis" ||
          location.view === "methodology" ||
          location.view === "scores" ||
          location.view === "notes"
        ? location.view
        : "summary",
  );
  const call = q.data;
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
              <Section
                title="Retained canonical source"
                meta={canonicalRetained.data?.rule_version ?? "Exact source archive"}
              >
                <QueryState
                  pending={canonicalRetained.isPending}
                  error={canonicalRetained.error}
                  retry={canonicalRetained.refetch}
                >
                  {canonicalTurn ? (
                    <blockquote>
                      {canonicalTurn.speaker}: {canonicalTurn.text}
                    </blockquote>
                  ) : (
                    <Notice tone="warning">
                      The requested source turn is unavailable. No replacement turn was selected.
                    </Notice>
                  )}
                  <p className="b2-meta">
                    The transcript below uses this retained source snapshot.
                  </p>
                </QueryState>
              </Section>
            ) : null}
            <CallDetail
              presentation="workspace"
              workspaceSource={canonicalSource ? "canonical" : "source"}
              openShare={shareRequested && !!canonicalTurn}
              key={`${call.id}:${canonicalSource?.[1] ?? runId ?? "legacy"}`}
              call={
                canonicalSource
                  ? {
                      ...call,
                      insight: null,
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
                canonicalSource ? undefined : <CanonicalCallAnalysis callId={call.id} />
              }
              canAssign={c.manager}
              onReanalyze={
                c.manager
                  ? async (id) => {
                      await rescoreCall(id);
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
            {runId && tab === "analysis" && <DisputeReview callId={call.id} runId={runId} />}
          </>
        )}
      </QueryState>
    </>
  );
}

function DisputeReview({ callId, runId }: { callId: string; runId: string }) {
  const { service } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const events = useQuery(behaviorEventsQuery(runId, c.organizationId)),
    disputes = useQuery(disputesQuery(c.organizationId, callId));
  const [event, setEvent] = useState(""),
    [reason, setReason] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const mutate = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      setReason("");
      await qc.invalidateQueries({ queryKey: ["coaching-disputes"] });
      await qc.invalidateQueries({ queryKey: ["workspace-intelligence"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Review could not save.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="b2-card">
      <h2>Interpretation review</h2>
      <p>
        Flag a reading without changing its original evidence. Open, under-review and corrected
        readings are excluded from new measurements; saved reports keep their original snapshot.
      </p>
      <QueryState
        pending={events.isPending || disputes.isPending}
        error={events.error ?? disputes.error}
        retry={() => Promise.all([events.refetch(), disputes.refetch()])}
      >
        <Field label="Observed reading">
          <select value={event} onChange={(e) => setEvent(e.target.value)}>
            <option value="">Choose a reading</option>
            {events.data?.map((e) => (
              <option key={e.id} value={e.id}>
                {e.assessment.rep_behavior || e.assessment.interpretation || e.family}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reason">
          <textarea maxLength={4000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {event && (
          <Go area="knowledge" view="create" id={event}>
            Save this source as a knowledge candidate
          </Go>
        )}
        <Action
          disabled={!event || !reason.trim() || busy}
          onClick={() => void mutate(() => openDispute(event, reason))}
        >
          Submit interpretation for review
        </Action>
        {disputes.data?.map((d) => (
          <article key={d.id}>
            <h3>{d.status.replace("_", " ")}</h3>
            <p>{d.reason}</p>
            {d.resolution && <p>{d.resolution}</p>}
            {c.manager && ["open", "under_review"].includes(d.status) && (
              <ReviewDecision
                dispute={d}
                disabled={busy}
                save={(s, r) => mutate(() => resolveDispute(d, s, r))}
              />
            )}
          </article>
        ))}
      </QueryState>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
function ReviewDecision({
  dispute,
  disabled,
  save,
}: {
  dispute: BehaviorDispute;
  disabled: boolean;
  save: (s: BehaviorDispute["status"], r: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  return (
    <>
      <Field label="Review explanation">
        <textarea value={note} maxLength={4000} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {dispute.status === "open" ? (
        <Action disabled={disabled || !note.trim()} onClick={() => void save("under_review", note)}>
          Begin review
        </Action>
      ) : (
        <>
          <Action disabled={disabled || !note.trim()} onClick={() => void save("upheld", note)}>
            Uphold original reading
          </Action>
          <Action disabled={disabled || !note.trim()} onClick={() => void save("corrected", note)}>
            Mark reading corrected
          </Action>
        </>
      )}
    </>
  );
}
