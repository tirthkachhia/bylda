import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Field, Modal, Notice, Section } from "../primitives";
import { QueryState } from "./QueryState";
import { FingerprintView, Position } from "../visualizations";
import { behaviorKeys, behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { landscapeFingerprint, landscapeQuery } from "@/lib/bylda-v2/landscape";
import {
  canonicalProfilesQuery,
  canonicalDisputesQuery,
  canonicalObservationsQuery,
  queueCanonicalAnalysis,
  reviewCanonicalObservation,
  type CanonicalObservation,
} from "@/lib/bylda-v2/canonical";

export function CanonicalSourceReview({
  callIds,
  repId,
  initialBehavior = "discovery",
  search,
  outcome,
  sourcesOnly = false,
  measurement,
  period,
}: {
  callIds?: string[];
  repId?: string | null;
  initialBehavior?: BehaviorKey;
  search?: string;
  outcome?: string | null;
  sourcesOnly?: boolean;
  measurement?: import("@/lib/bylda-v2/canonical").CanonicalExplorerRow["current"];
  period?: { start: string; end: string };
}) {
  const { service, sourceFilter, go } = useWorkspace(),
    c = service.context!;
  const [selected, setSelected] = useState<BehaviorKey>(initialBehavior),
    [until] = useState(() => new Date().toISOString());
  const days = sourceFilter?.days ?? 60,
    since = new Date(Date.parse(until) - days * 86400000).toISOString();
  const scopeRep = c.manager ? (repId ?? sourceFilter?.repId ?? null) : c.representativeId;
  const profiles = useQuery(canonicalProfilesQuery(c.organizationId, callIds ?? []));
  const landscape = useQuery({
    ...landscapeQuery(c.organizationId, scopeRep, days),
    enabled: !callIds,
  });
  const sources = useInfiniteQuery(
    canonicalObservationsQuery(c.organizationId, {
      callIds,
      since: period?.start ?? (callIds ? undefined : since),
      until: period?.end ?? (callIds ? undefined : until),
      repId: scopeRep,
      behavior: selected,
      search,
      outcome,
    }),
  );
  const events = sources.data?.pages.flatMap((page) => page.items) ?? [];
  const samples = behaviorKeys.map((key) => {
    if (!callIds)
      return { key, sample: landscape.data?.find((row) => row.behavior === key)?.current };
    const rows =
      profiles.data?.flatMap((profile) =>
        profile.rows.filter((row) => row.behavior === key).map((row) => row.current),
      ) ?? [];
    return {
      key,
      sample: {
        observed: rows.reduce((sum, row) => sum + row.observed, 0),
        eligible: rows.reduce((sum, row) => sum + row.eligible, 0),
        calls: rows.reduce((sum, row) => sum + row.calls, 0),
        period: { start: since, end: until, label: "Loaded conversations" },
        rateAvailable: rows.some((row) => row.eligible > 0),
      },
    };
  });
  const current = measurement ?? samples.find((row) => row.key === selected)?.sample;
  const selectedEvents = events.filter((event) => event.behavior_key === selected);
  const repeatedCalls = new Set(
    selectedEvents.filter((event) => event.observed).map((event) => event.call_id),
  ).size;
  const [flag, setFlag] = useState<CanonicalObservation | null>(null),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const qc = useQueryClient();
  async function submitFlag(event: React.FormEvent) {
    event.preventDefault();
    if (!flag || busy) return;
    setBusy(true);
    setError("");
    try {
      await reviewCanonicalObservation(c.organizationId, flag.id, reason);
      setFlag(null);
      setReason("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["canonical-observations"] }),
        qc.invalidateQueries({ queryKey: ["canonical-call-profiles"] }),
        qc.invalidateQueries({ queryKey: ["v2-landscape"] }),
        qc.invalidateQueries({ queryKey: ["canonical-explorer"] }),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The observation could not be flagged.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section
      title="Patterns and source observations"
      meta={
        callIds ? "canonical-v1 · loaded conversations" : "canonical-v1 · selected source period"
      }
    >
      {!sourcesOnly && (
        <QueryState
          pending={callIds ? profiles.isPending : landscape.isPending}
          error={callIds ? profiles.error : landscape.error}
          retry={callIds ? profiles.refetch : landscape.refetch}
        >
          <div className="b2-canonical-patterns">
            {samples.map(({ key, sample }) => (
              <button
                key={key}
                className="b2-card b2-pattern-choice"
                aria-pressed={selected === key}
                onClick={() => setSelected(key)}
              >
                <strong>{behaviorLabels[key]}</strong>
                <Position value={sample?.rateAvailable ? sample : null} color={key} />
                <small>{sample?.calls ?? 0} source calls</small>
              </button>
            ))}
          </div>
        </QueryState>
      )}
      <Section
        title={behaviorLabels[selected]}
        meta={
          current?.eligible
            ? `${current.observed} observed / ${current.eligible} verified opportunities`
            : "No verified eligible opportunities"
        }
      >
        {current && current.eligible > 0 && (
          <Notice>
            {current.observed >= 5 && repeatedCalls >= 3
              ? `Recurring observations are supported by at least ${repeatedCalls} inspected calls. This does not establish cause or representative quality.`
              : "Descriptive source sample. A recurring pattern needs at least five occurrences across three calls; smaller samples remain available for inspection."}
          </Notice>
        )}
        <QueryState pending={sources.isPending} error={sources.error} retry={sources.refetch}>
          {selectedEvents.map((event) => (
            <article className="b2-canonical-observation" key={event.id}>
              <div className="b2-section-heading">
                <strong>
                  {event.observed ? "Observed" : "Not observed in this eligible exchange"}
                </strong>
                <span className="b2-meta">{event.confidence} confidence</span>
              </div>
              <p>{event.opportunity}</p>
              {event.explanation && event.explanation !== event.opportunity && (
                <details className="b2-observation-details">
                  <summary>Why this was flagged</summary>
                  <p>{event.explanation}</p>
                </details>
              )}
              {event.evidence.rep.slice(0, 1).map((turn) => (
                <blockquote key={turn.turn_id}>{turn.text}</blockquote>
              ))}
              <div className="b2-actions">
                <Action
                  onClick={() =>
                    go("call", `canonical:${event.run_id}:${event.anchor}`, event.call_id)
                  }
                >
                  Inspect source
                </Action>
                <Action
                  onClick={() => {
                    setFlag(event);
                    setReason("");
                    setError("");
                  }}
                >
                  Flag reading
                </Action>
              </div>
            </article>
          ))}
          {!selectedEvents.length && (
            <Notice>
              No source observations for this behavior on this page. Unknown eligibility is excluded
              from the denominator.
            </Notice>
          )}
          {sources.hasNextPage && (
            <Action
              disabled={sources.isFetchingNextPage}
              onClick={() => void sources.fetchNextPage()}
            >
              {sources.isFetchingNextPage ? "Loading…" : "Load more source observations"}
            </Action>
          )}
        </QueryState>
      </Section>
      <Notice>
        Frequency describes independently verified detected opportunities, not exhaustive exposure.
        More premature responses is not better. Open fingerprint axes mean unavailable eligibility;
        0/n is a measured zero.
      </Notice>
      <Modal
        title="Flag a canonical reading"
        description="The reading is excluded from current rates while it is under review."
        open={!!flag}
        onClose={() => {
          if (!busy) setFlag(null);
        }}
      >
        <form onSubmit={(event) => void submitFlag(event)}>
          <Field label="Source issue">
            <textarea
              required
              minLength={8}
              maxLength={4000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={busy}
            />
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
          <Action type="submit" primary disabled={busy || reason.trim().length < 8}>
            {busy ? "Saving…" : "Submit for review"}
          </Action>
        </form>
      </Modal>
    </Section>
  );
}

export function CanonicalCallAnalysis({ callId }: { callId: string }) {
  const { service } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const [waiting, setWaiting] = useState(false),
    [enqueuing, setEnqueuing] = useState(false),
    [error, setError] = useState("");
  const q = useQuery({
    ...canonicalProfilesQuery(c.organizationId, [callId]),
    refetchInterval: (query) =>
      waiting ||
      query.state.data?.some((row) => ["queued", "processing"].includes(row.status ?? ""))
        ? 5000
        : false,
  });
  const profile = q.data?.[0];
  const complete = profile?.status === "completed",
    failed = profile?.status === "failed";
  useEffect(() => {
    if (waiting && !enqueuing && (complete || failed)) setWaiting(false);
  }, [complete, failed, waiting, enqueuing]);
  async function analyze() {
    if (waiting || enqueuing) return;
    setEnqueuing(true);
    setError("");
    try {
      await queueCanonicalAnalysis(callId);
      await q.refetch();
      setWaiting(true);
      await qc.invalidateQueries({ queryKey: ["canonical-observations"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Canonical analysis could not be queued.");
      setWaiting(false);
    } finally {
      setEnqueuing(false);
    }
  }
  // A queued request may precede the worker's first durable job. Keep polling until
  // that job settles; opening another page leaves the server worker running.
  const queued = waiting && !complete && !failed;
  return (
    <Section
      title="Canonical behavioral fingerprint"
      meta="five independent source rules · canonical-v1"
    >
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        <FingerprintView values={landscapeFingerprint(profile?.rows)} />
      </QueryState>
      {(queued || ["queued", "processing"].includes(profile?.status ?? "")) && (
        <Notice>
          Analyzing the saved transcript. Complete source chunks are retained in the background.
        </Notice>
      )}
      {complete && (
        <Notice>
          Current verified source opportunities are available below. A behavior without an eligible
          opportunity remains unmeasured.
        </Notice>
      )}
      {(error || failed) && (
        <Notice tone="error">
          {error || "Canonical analysis did not complete. Retry the saved transcript."}
        </Notice>
      )}
      {c.manager && !complete && (
        <Action
          disabled={enqueuing || queued || profile?.status === "processing"}
          onClick={() => void analyze()}
        >
          {queued ? "Queued for canonical analysis…" : "Analyze canonical behaviors"}
        </Action>
      )}
      <CanonicalSourceReview callIds={[callId]} />
      <CanonicalReviews callId={callId} />
    </Section>
  );
}
function CanonicalReviews({ callId }: { callId: string }) {
  const { service } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const q = useQuery(canonicalDisputesQuery(c.organizationId, callId));
  const [selected, setSelected] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = q.data?.filter((row) => row.status === "open") ?? [],
    current = pending.find((row) => row.id === selected) ?? pending[0];
  async function resolve(status: "upheld" | "rejected") {
    if (!current || busy || note.trim().length < 8) return;
    setBusy(true);
    setError("");
    try {
      await reviewCanonicalObservation(
        c.organizationId,
        current.event_id,
        note,
        status,
        current.id,
      );
      setNote("");
      await Promise.all([
        q.refetch(),
        qc.invalidateQueries({ queryKey: ["canonical-observations"] }),
        qc.invalidateQueries({ queryKey: ["canonical-call-profiles"] }),
        qc.invalidateQueries({ queryKey: ["v2-landscape"] }),
        qc.invalidateQueries({ queryKey: ["canonical-explorer"] }),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The reading could not be reviewed.");
    } finally {
      setBusy(false);
    }
  }
  if (!q.isPending && !q.error && !q.data?.length) return null;
  return (
    <Section title="Canonical source reviews">
      <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
        {q.data?.map((row) => (
          <article className="b2-list-row" key={row.id}>
            <span>
              <strong>{behaviorLabels[row.event.behavior_key]}</strong>
              <p>{row.reason}</p>
              {row.resolution && <p>{row.resolution}</p>}
            </span>
            <span className="b2-meta">{row.status}</span>
          </article>
        ))}
        {c.manager && current && (
          <>
            <Field label="Reading to review">
              <select
                value={current.id}
                onChange={(event) => {
                  setSelected(event.target.value);
                  setNote("");
                }}
              >
                {pending.map((row) => (
                  <option key={row.id} value={row.id}>
                    {behaviorLabels[row.event.behavior_key]} · {row.reason.slice(0, 70)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Resolution note">
              <textarea
                minLength={8}
                maxLength={4000}
                value={note}
                disabled={busy}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            <div className="b2-actions">
              <Action
                disabled={busy || note.trim().length < 8}
                onClick={() => void resolve("upheld")}
              >
                Uphold reading
              </Action>
              <Action
                disabled={busy || note.trim().length < 8}
                onClick={() => void resolve("rejected")}
              >
                Reject reading
              </Action>
            </div>
          </>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </QueryState>
    </Section>
  );
}
