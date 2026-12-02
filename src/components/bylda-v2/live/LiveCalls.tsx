import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Empty, Field, Go, Modal, Notice } from "../primitives";
import { QueryState } from "./QueryState";
import {
  loadCoachingCallsPage,
  coachingCallQuery,
  formatDuration,
  formatWhen,
} from "@/lib/coaching/calls";
import { repsQuery, rescoreCall } from "@/lib/queries";
import { BulkCallUpload } from "@/components/app/coaching/BulkCallUpload";
import { CallDetail, type DetailTab } from "@/components/app/coaching/CallDetail";
import { behaviorRunSourceQuery, behaviorEventsQuery } from "@/lib/coaching/behavior";
import { resolveBehaviorSource, type CallSourceTarget } from "@/lib/coaching/source-navigation";
import {
  disputesQuery,
  openDispute,
  resolveDispute,
  type BehaviorDispute,
} from "@/lib/coaching/disputes";

export function LiveCalls() {
  const { service, go, location, callView } = useWorkspace();
  const c = service.context!;
  const [search, setSearch] = useState(callView.current?.q ?? ""),
    [query, setQuery] = useState(search),
    [rep, setRep] = useState(callView.current?.rep ?? ""),
    [oldest, setOldest] = useState(callView.current?.sort === "oldest"),
    [importing, setImporting] = useState(location.view === "import");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    callView.current = {
      q: search,
      rep,
      outcome: "",
      queue: "All calls",
      sort: oldest ? "oldest" : "newest",
      density: "Compact",
      selected: "",
      checked: [],
      filters: false,
      lens: "Table",
    };
  }, [search, rep, oldest, callView]);
  const scope = {
    organizationId: c.organizationId,
    repId: c.manager ? rep || null : c.representativeId,
    since: null,
    search: query,
    oldestFirst: oldest,
  };
  const q = useInfiniteQuery({
    queryKey: ["v2-calls", scope],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      signal.throwIfAborted();
      const page = await loadCoachingCallsPage(scope, pageParam, signal);
      signal.throwIfAborted();
      return page;
    },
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
  return (
    <>
      <div className="b2-toolbar">
        <input
          className="b2-search"
          type="search"
          aria-label="Search all authorized conversations"
          placeholder="Search names, transcripts or summaries…"
          maxLength={200}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {c.manager && (
          <select aria-label="Representative" value={rep} onChange={(e) => setRep(e.target.value)}>
            <option value="">All authorized representatives</option>
            {reps.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Call order"
          value={oldest ? "oldest" : "newest"}
          onChange={(e) => setOldest(e.target.value === "oldest")}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <Action onClick={() => setImporting(true)}>Import</Action>
        <Action onClick={() => void q.refetch()}>Refresh</Action>
      </div>
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        <p className="b2-meta">
          {q.data?.pages[0].total ?? "Unknown"} matching calls · {calls.length} loaded · search
          includes all authorized calls
        </p>
        {!calls.length ? (
          <Empty title="No matching conversations" />
        ) : (
          <div className="b2-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Conversation</th>
                  <th>Representative</th>
                  <th>Call date</th>
                  <th>Duration</th>
                  <th>Processing</th>
                </tr>
              </thead>
              <tbody>
                {calls.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <button className="b2-link" onClick={() => go("call", undefined, x.id)}>
                        {x.company !== "No company" ? x.company : x.contactName}
                      </button>
                    </td>
                    <td>{x.repName}</td>
                    <td>{formatWhen(x.started_at ?? x.created_at)}</td>
                    <td>{formatDuration(x.duration)}</td>
                    <td>
                      {x.coaching_stage ?? (x.insight ? "analyzed" : "unknown")}
                      {x.coaching_error && <span> · Processing error</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {q.hasNextPage && (
          <Action disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            {q.isFetchingNextPage ? "Loading…" : "Load more conversations"}
          </Action>
        )}
      </QueryState>
      <Modal
        title="Import conversations"
        description="Upload recordings or TXT transcripts through the existing secure importer."
        open={importing}
        onClose={() => setImporting(false)}
      >
        <LiveImport />
      </Modal>
    </>
  );
}

function LiveImport() {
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
            onImported={() => void qc.invalidateQueries({ queryKey: ["v2-calls"] })}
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
  const [tab, setTab] = useState<DetailTab>(
    location.view === "transcript" ? "transcript" : "summary",
  );
  const call = q.data;
  const source = /^source:([^:]+):(\d+)$/.exec(location.view ?? "");
  const runId = source?.[1] ?? call?.insight?.vertical_insights?.behavior_analysis?.run_id ?? null;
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
            <CallDetail
              key={`${call.id}:${runId ?? "legacy"}`}
              call={call}
              tab={tab}
              onTab={setTab}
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
                runId
                  ? retained.isPending
                    ? "loading"
                    : retained.error || resolution?.status !== "available"
                      ? "unavailable"
                      : "ready"
                  : "legacy"
              }
              sourceTurns={resolution?.status === "available" ? resolution.turns : null}
              sourceStructuredTurns={
                resolution?.status === "available"
                  ? retained.data?.source_snapshot.structured_turns
                  : null
              }
              sourceAnalysis={resolution?.status === "available" ? retained.data?.analysis : null}
              sourceRunId={resolution?.status === "available" ? runId : null}
              highlightedTurnId={
                resolution?.status === "available" ? resolution.highlightedTurnId : null
              }
              seekSeconds={resolution?.status === "available" ? resolution.seekSeconds : null}
            />
            {retained.error && (
              <Notice tone="warning">
                Retained evidence could not load.{" "}
                <Action onClick={() => void retained.refetch()}>Retry source</Action>
              </Notice>
            )}
            {runId && <DisputeReview callId={call.id} runId={runId} />}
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
