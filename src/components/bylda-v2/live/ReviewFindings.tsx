import { ScopedRecordedOutcomes } from "@/components/app/coaching/RecordedOutcomes";
import { useSales } from "@/lib/bylda-v2/sales-service";
import { CallSales } from "./SalesEvidence";
import { CallCorrection } from "./CallCorrection";
import { NextCallPractice } from "./NextCallPractice";
import { TeamPracticeNote } from "./TeamPracticeNote";
import { Interpretation } from "@/components/app/coaching/Interpretation";
import { MessageSquareQuote } from "lucide-react";
import { useState, useRef } from "react";
import { useQuery, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useWorkspace } from "../context";
import { Action, Go, Field, Section, Notice, Modal } from "../primitives";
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

export function ReviewFindings({
  call,
  preparing = false,
}: {
  call: CoachingCall;
  preparing?: boolean;
}) {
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
  const [retrying, setRetrying] = useState(false);
  const [confirmCall, setConfirmCall] = useState<string | null>(null);
  const checkButton = useRef<HTMLButtonElement>(null);
  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    setMessage("");
    try {
      await queueCanonicalAnalysis(call.id);
      setMessage("Analysis requested.");
      await qc.invalidateQueries({ queryKey: ["canonical-call-profiles"] });
      await q.refetch();
    } catch {
      setMessage("Analysis could not start. Try again.");
    } finally {
      setRetrying(false);
    }
  };
  const sales = useSales(c, { call: call.id });
  const run =
    !active && !preparing && !q.isPending && !q.error && !profile.error
      ? (profile.data?.[0]?.runId ?? null)
      : null;
  return (
    <>
      <CallSales call={call.id} query={sales} section="summary" />
      <ScopedRecordedOutcomes
        organizationId={c.organizationId}
        repId={c.manager ? call.rep_id : c.representativeId}
        callId={call.id}
      />
      <CallCorrection call={call.id} run={run}>
        <QueryState
          pending={q.isPending}
          error={q.error || profile.error}
          retry={() => {
            void q.refetch();
            void profile.refetch();
          }}
        >
          {!ordered.length && !active && !preparing && !profile.isPending && (
            <div className="review-empty">
              <Notice>
                {profile.data?.[0]?.reviewState === "complete"
                  ? "No eligible behavior found on this call."
                  : "No graded finding is available for this call."}
              </Notice>
              {c.manager && call.transcript?.trim() && (
                <>
                  <Action
                    ref={checkButton}
                    disabled={retrying || profile.isFetching}
                    onClick={() => setConfirmCall(call.id)}
                  >
                    {retrying ? "Requesting analysis…" : "Check behaviors again"}
                  </Action>
                  <Modal
                    title="Check behaviors again?"
                    open={confirmCall === call.id}
                    returnFocus={checkButton}
                    onClose={() => setConfirmCall(null)}
                    description="A new check of the saved transcript may change this call’s findings."
                  >
                    <div className="flex flex-wrap justify-end gap-3">
                      <Action onClick={() => setConfirmCall(null)}>Cancel</Action>
                      <Action
                        primary
                        disabled={retrying || profile.isFetching}
                        onClick={() => {
                          setConfirmCall(null);
                          void retry();
                        }}
                      >
                        Run check
                      </Action>
                    </div>
                  </Modal>
                </>
              )}
              {message && <p role="status">{message}</p>}
            </div>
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
          {run && <NextCallPractice key={run} call={call.id} run={run} />}
          <CanonicalReviews callId={call.id} />
        </QueryState>
        <CallSales call={call.id} query={sales} section="details" />
      </CallCorrection>
    </>
  );
}
function Script({
  script,
  view,
  callId,
}: {
  script: NonNullable<ReturnType<typeof coachingFor>["script"]>;
  view: string;
  callId: string;
}) {
  const [feedback, setFeedback] = useState("");
  const { line, branch, cue } = script;
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        branch ? line + "\n\n" + branch.when + "\n" + branch.line : line,
      );
      setFeedback("Copied");
    } catch {
      setFeedback("Select the text to copy it.");
    }
  }
  return (
    <>
      <p className="b2-practice-line">“{line}”</p>
      <details className="b2-script" onToggle={() => setFeedback("")}>
        <summary>Practice script</summary>
        <small className="bylda-script-source">
          {"model" in script ? "AI draft · " + script.model : "Practice template"}
        </small>
        <Go area="call" id={callId} view={view}>
          Buyer cue{cue.start_s != null ? " · " + time(cue.start_s) : ""}
        </Go>
        {branch && (
          <>
            <strong>{branch.when}</strong>
            <p>“{branch.line}”</p>
          </>
        )}
        <div className="b2-actions">
          <Action onClick={() => void copy()}>Copy script</Action>
          <span role="status">{feedback}</span>
        </div>
      </details>
    </>
  );
}
function Finding({ item, primary }: { item: CanonicalObservation; primary: boolean }) {
  const { service, go } = useWorkspace(),
    c = service.context!,
    qc = useQueryClient();
  const info = coachingFor(item);
  const repId = item.rep_id;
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
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["canonical-disputes"] }),
          qc.invalidateQueries({
            queryKey: [
              "sales-context",
              c.organizationId,
              c.userId,
              "call-correction",
              item.call_id,
            ],
          }),
        ]);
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
          {!pending && item.explanation && <Interpretation text={clean(item.explanation)} />}
          <details open={pending || !item.explanation}>
            <summary>Call evidence</summary>
            <ul className="b2-finding-summary">
              <li>{item.observed ? info.win : info.question}</li>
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
              Inspect source{" "}
            </Go>
          </details>
        </div>
        <aside className="b2-audit-panel b2-overview b2-review-advice">
          <h3>
            <MessageSquareQuote size={17} aria-hidden />
            {primary ? "Try next" : "Practice option"}
          </h3>
          {info.script && disputes.isSuccess && !pending && !flag ? (
            <Script
              key={item.id}
              script={info.script}
              view={source(info.script.cue.turn_id)}
              callId={item.call_id}
            />
          ) : (
            <p className="b2-practice-line">{info.action}</p>
          )}
          <details>
            <summary>Why it may matter</summary>
            <p>{info.why}</p>
            {!info.script?.stop && !item.observed && (
              <p className="b2-secondary">{info.alternative}</p>
            )}
          </details>
          {c.manager &&
            disputes.isSuccess &&
            !pending &&
            !flag &&
            !info.script?.stop &&
            !info.script?.check &&
            !info.refused &&
            item.behavior_key !== "premature" && (
              <TeamPracticeNote org={c.organizationId} user={c.userId} skill={item.behavior_key} />
            )}
          <details>
            <summary>Practice check</summary>
            <p>{info.check}</p>
          </details>
          {primary && repId && (
            <button
              type="button"
              className="b2-button"
              onClick={() => go("development", "create:" + item.behavior_key, repId)}
            >
              Set coaching focus
            </button>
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
        qc.invalidateQueries({
          queryKey: ["sales-context", c.organizationId, c.userId, "call-correction", callId],
        }),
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
