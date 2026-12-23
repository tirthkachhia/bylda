import { useState } from "react";
import { useQuery, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "../context";
import { Action, Go, Field, Section, Notice } from "../primitives";
import { BehaviorIcon } from "../visualizations";
import { QueryState } from "./QueryState";
import {
  canonicalObservationsQuery,
  canonicalDisputesQuery,
  reviewCanonicalObservation,
  queueCanonicalAnalysis,
  canonicalProfilesQuery,
  canonicalJobActive,
  type CanonicalObservation,
} from "@/lib/bylda-v2/canonical";
import { behaviorLabels } from "@/lib/bylda-v2/types";
import { time } from "@/lib/bylda-v2/format";
import { core, coachingFor, prioritize, clean } from "@/lib/bylda-v2/coaching";
import type { CoachingCall } from "@/lib/coaching/calls";

export function ReviewFindings({ call }: { call: CoachingCall }) {
  const { service, location, go } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const profile = useQuery(canonicalProfilesQuery(c.organizationId, [call.id]));
  const active = canonicalJobActive(profile.data?.[0]);
  const q = useInfiniteQuery(
    canonicalObservationsQuery(c.organizationId, {
      callIds: [call.id],
      revision: profile.data?.[0]?.runId,
    }),
  );
  const key = core.find((k) => k === location.behavior);
  const list = prioritize(q.data?.pages.flatMap((p) => p.items) ?? [], key);
  const primary =
    list.find((m) => !m.observed && m.behavior_key === key) ??
    list.find((m) => m.behavior_key === key) ??
    list.find((m) => !m.observed) ??
    list[0];
  const win = list.find((m) => m.observed);
  const first = c.manager ? primary : (win ?? primary);
  const ordered = [...new Set([first, primary, win, ...list])].filter(
    (x): x is CanonicalObservation => !!x,
  );
  // Positions come from the same verified transcript turns as the cards.
  // Keep one link per time slot so close or repeated events remain individually reachable in the cards.
  const timed = ordered.flatMap((item) => {
    const t = item.evidence.rep[0];
    return t?.start_s != null && t.start_s >= 0 ? [{ item, at: t.start_s, turn: t.turn_id }] : [];
  });
  const end = Math.max(call.duration ?? 0, ...timed.map((t) => t.at));
  const markers = timed
    .filter((t, i) => timed.slice(0, i).every((other) => Math.abs(other.at - t.at) > end * 0.19))
    .sort((a, b) => a.at - b.at);
  const [limit, setLimit] = useState(1),
    [message, setMessage] = useState("");
  const retry = async () => {
    try {
      await queueCanonicalAnalysis(call.id);
      setMessage("Analysis requested.");
      await qc.invalidateQueries({ queryKey: ["canonical-call-profiles"] });
      await q.refetch();
    } catch {
      setMessage("Analysis could not start. Try again.");
    }
  };
  return (
    <QueryState
      pending={q.isPending}
      error={q.error || profile.error}
      retry={() => {
        void q.refetch();
        void profile.refetch();
      }}
    >
      {!ordered.length && !active && !profile.isPending && (
        <Notice>
          No verified finding is available for this call.{" "}
          {c.manager && !profile.isFetching && call.transcript && (
            <Action onClick={() => void retry()}>Check behaviors again</Action>
          )}
          {message}
        </Notice>
      )}
      {markers.length > 1 && end > 0 && (
        <section className="b2-exchange-strip" aria-label="Key moments">
          <span className="b2-meta">
            {call.duration && call.duration >= end ? "Key moments" : "Timed findings"}
          </span>
          <div className="b2-exchange-line">
            {markers.map(({ item, at, turn }) => (
              <button
                key={item.id}
                data-behavior={item.behavior_key}
                style={{ left: (100 * at) / end + "%" }}
                onClick={() => go("call", "canonical:" + item.run_id + ":" + turn, call.id)}
              >
                <span>{behaviorLabels[item.behavior_key]}</span>
                <time>{time(at)}</time>
              </button>
            ))}
          </div>
        </section>
      )}
      {ordered.slice(0, limit).map((item) => (
        <Finding key={item.id} item={item} primary={item === primary} />
      ))}
      {(limit < ordered.length || q.hasNextPage) && (
        <Action
          onClick={() => {
            if (limit >= ordered.length) void q.fetchNextPage();
            setLimit((n) => n + 3);
          }}
        >
          More findings
        </Action>
      )}
      <CanonicalReviews callId={call.id} />
    </QueryState>
  );
}
function Finding({ item, primary }: { item: CanonicalObservation; primary: boolean }) {
  const { service } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const info = coachingFor(item);
  const [flag, setFlag] = useState(false),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const source = (turn: number) => "canonical:" + item.run_id + ":" + turn;
  const disputes = useQuery(canonicalDisputesQuery(c.organizationId, item.call_id));
  const pending = disputes.data?.some((d) => d.event_id === item.id && d.status === "open");
  async function submit(useful?: boolean) {
    setBusy(true);
    try {
      if (useful === undefined) {
        await reviewCanonicalObservation(c.organizationId, item.id, reason);
        await qc.invalidateQueries({ queryKey: ["canonical-disputes"] });
        setFlag(false);
        setMessage("Sent for review.");
      } else {
        // The generated schema predates finding votes.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase as any)
          .from("coaching_finding_votes")
          .upsert(
            { event_id: item.id, user_id: c.userId, useful },
            { onConflict: "event_id,user_id" },
          );
        if (error) throw error;
        setMessage(useful ? "Marked useful." : "Marked not useful.");
      }
    } catch {
      setMessage("Couldn’t save your feedback. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="b2-finding" data-finding-id={info.observationId}>
      <header>
        <BehaviorIcon behavior={item.behavior_key} />
        <h2>{info.label}</h2>
        <strong>{item.observed ? "Done" : "Missed"}</strong>
        {pending && <span>Under review · still counted</span>}
      </header>
      <div className="b2-coach-grid">
        <div>
          <h3>Call evidence</h3>
          <ul className="b2-finding-summary">
            <li>{item.observed ? info.win : info.question}</li>
            {item.explanation && (
              <li>
                <details>
                  <summary>AI interpretation</summary>
                  <p>{clean(item.explanation)}</p>
                </details>
              </li>
            )}
          </ul>
          {info.turns.map((t) => (
            <div key={t.turn_id} className="b2-speech" data-speaker={t.speaker}>
              <Go area="call" id={item.call_id} view={source(t.turn_id)}>
                {t.start_s === null ? "Source" : time(t.start_s)}
              </Go>
              <strong>
                {t.speaker === "customer" ? "Buyer" : t.speaker === "rep" ? "Rep" : "Speaker"}
              </strong>
              <span>{t.text}</span>
            </div>
          ))}
          <Go area="call" view={source(item.anchor)} id={item.call_id}>
            Inspect source
          </Go>
        </div>
        <aside className="b2-audit-panel">
          <h3>Why it may matter</h3>
          <p>{info.why}</p>
          {!item.observed && <p className="b2-secondary">{info.alternative}</p>}
          <h3>{primary ? "Try next" : "Practice option"}</h3>
          <p>{info.action}</p>
          <h3>Practice check</h3>
          <p>{info.check}</p>
          {primary && item.rep_id && (
            <Go area="development" view={"create:" + item.behavior_key} id={item.rep_id}>
              Set coaching focus
            </Go>
          )}
        </aside>
      </div>
      <div className="b2-actions">
        <Action disabled={busy} onClick={() => void submit(true)}>
          Useful
        </Action>
        <Action disabled={busy} onClick={() => void submit(false)}>
          Not useful
        </Action>
        {!pending && <Action onClick={() => setFlag(!flag)}>This is wrong</Action>}
        <Go area="call" view={"share:" + source(item.anchor)} id={item.call_id}>
          Share exchange
        </Go>
        <span role="status">{message}</span>
      </div>
      {flag && (
        <>
          <Field label="What did we miss?">
            <textarea value={reason} maxLength={4000} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Action disabled={busy || reason.trim().length < 8} onClick={() => void submit()}>
            Send for review
          </Action>
        </>
      )}
    </article>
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
        qc.invalidateQueries({ queryKey: ["v2-calls"] }),
        qc.invalidateQueries({ queryKey: ["v2-home-calls"] }),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The reading could not be reviewed.");
    } finally {
      setBusy(false);
    }
  }
  if (!q.isPending && !q.error && !q.data?.length) return null;
  return (
    <Section title="Disputed findings">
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
            <Field label="Finding to review">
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
                Finding stands
              </Action>
              <Action
                disabled={busy || note.trim().length < 8}
                onClick={() => void resolve("rejected")}
              >
                Finding was wrong
              </Action>
            </div>
          </>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </QueryState>
    </Section>
  );
}
