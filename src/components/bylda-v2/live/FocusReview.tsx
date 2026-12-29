import { RepProgress } from "./RepProgress";
import { Interpretation } from "@/components/app/coaching/Interpretation";
import { salesDb, useSales } from "@/lib/bylda-v2/sales-service";
import { DealLine, SalesPanel } from "./SalesEvidence";
import type { SaleRow, SalesData } from "@/lib/bylda-v2/sales";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, RotateCcw } from "lucide-react";
import { useWorkspace } from "../context";
import { loadFocusEvidence, type LiveObjective } from "@/lib/bylda-v2/development-service";
import {
  compareFocus,
  matchesFocus,
  practiceFor,
  type FocusEvidence,
  type Moment,
} from "@/lib/bylda-v2/focus-review";
import { behaviorLabels } from "@/lib/bylda-v2/types";
import "@/styles/focus-review.css";

const date = (s: string) =>
  new Date(s).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
export function FocusReview({ objective: o }: { objective: LiveObjective }) {
  const { service, go } = useWorkspace();
  const c = service.context!;
  const query = useQuery({
    queryKey: [
      "focus-evidence",
      c.organizationId,
      c.userId,
      o.id,
      o.version,
      o.scope,
      o.followUp?.period?.end,
    ],
    enabled: !!o.definitionId && !!o.baseline?.definitionId,
    queryFn: ({ signal }) => loadFocusEvidence(c.organizationId, o.id, signal),
    staleTime: 0,
    retry: 1,
  });
  const sales = useSales(
    c,
    { focus: o.id, version: o.version },
    !!o.baseline?.definitionId && !!query.data && !query.error,
  );
  if (!o.definitionId || !o.baseline?.definitionId) return null;
  if (query.isPending) return <p role="status">Checking the original calls…</p>;
  if (query.error)
    return (
      <p role="alert">
        Call examples could not load.{" "}
        <button className="b2-link" onClick={() => void query.refetch()}>
          Retry evidence
        </button>
      </p>
    );
  if (!query.data) return <p>Source review is unavailable for this focus.</p>;
  if (!matchesFocus(o, query.data))
    return (
      <p role="status">The sample has changed. Refresh measurements to review the latest calls.</p>
    );
  return (
    <>
      <ReviewPanel
        record={
          o.canManage && !sales.error && sales.data?.rows
            ? async (m, choice, why, minutes) => {
                const { error } = await salesDb().rpc("record_coaching_decision", {
                  p_org: c.organizationId,
                  p_focus: o.id,
                  p_version: o.version,
                  p_event: m.id,
                  p_decision: choice,
                  p_reason: why,
                  p_minutes: minutes,
                });
                if (error) throw new Error(error.message);
                await sales.refetch();
              }
            : undefined
        }
        sales={sales.error ? undefined : sales.data}
        objective={o}
        data={query.data}
        open={(m) =>
          go("call", "canonical:" + m.runId + ":" + m.anchor, m.callId, { behavior: o.behavior })
        }
      />
      {sales.error ? (
        <button className="b2-link" onClick={() => void sales.refetch()}>
          Retry linked deals
        </button>
      ) : (
        sales.data?.rows && (
          <SalesPanel
            data={sales.data}
            behavior={o.behavior}
            mode="focus"
            open={(id) => go("call", undefined, id)}
          />
        )
      )}
    </>
  );
}

export function ReviewPanel({
  objective: o,
  data,
  record,
  sales,
  open,
}: {
  objective: LiveObjective;
  data: FocusEvidence;
  sales?: SalesData;
  record?: (m: Moment, choice: string, why: string, minutes: number) => Promise<void>;
  open: (m: Moment) => void;
}) {
  const [phase, setPhase] = useState<"baseline" | "followUp">(
    data.followUp?.eligible ? "followUp" : "baseline",
  );
  const [observed, setObserved] = useState(false);
  const window = data.windows[phase];
  const sample = data[phase];
  const verdict = compareFocus(o, data);
  const examples =
    window?.state === "current"
      ? window.examples.filter(
          (m) =>
            sample?.eventIds.includes(m.id) &&
            o.participantIds.includes(m.repId) &&
            Number.isSafeInteger(m.anchor) &&
            m.anchor >= 0 &&
            m.callId &&
            m.runId,
        )
      : [];
  const example = examples.find((m) => m.observed === observed) ?? examples[0];
  return (
    <section className="focus-review" aria-label="Coaching review">
      <div className="fr-score" aria-live="polite">
        <div role="group" aria-label="Evidence period">
          {(["baseline", "followUp"] as const).map((k) => {
            const v = data[k];
            return (
              <button key={k} aria-pressed={phase === k} disabled={!v} onClick={() => setPhase(k)}>
                <span>{k === "baseline" ? "Before" : "Later"}</span>
                <strong>{v?.eligible ? v.observed + "/" + v.eligible : "—"}</strong>
              </button>
            );
          })}
        </div>
        {verdict.points !== undefined && (
          <b aria-label={verdict.points + " percentage points"}>
            {verdict.points > 0 ? "+" : ""}
            {verdict.points} pp
          </b>
        )}
        <details>
          <summary>How it’s measured</summary>
          <p>
            <strong>{behaviorLabels[o.behavior]}</strong> ·{" "}
            {o.scope === "personal_projection" ? "Your calls" : "Plan participants"}
          </p>
          <p>{data.definition}</p>
          {verdict.points !== undefined && <p>pp = percentage points. {verdict.reason}</p>}
          {sample && window?.state === "current" && (
            <p>
              {date(sample.period.start)} – {date(sample.period.end)} UTC · {sample.calls} calls ·{" "}
              {window.outcomeCalls} with manager outcomes
            </p>
          )}
        </details>
      </div>
      {verdict.points === undefined && (
        <p className="fr-meta" role="status">
          {verdict.reason}
        </p>
      )}
      {sample && window?.state === "current" ? (
        <>
          {phase === "followUp" && <RepProgress objective={o} data={data} open={open} />}
          <details className="fr-strip">
            <summary>
              Timeline · {sample.calls} {sample.calls === 1 ? "call" : "calls"}
            </summary>
            {!!window.timeline.length && (
              <div className="fr-timeline">
                <div
                  role="img"
                  aria-label={
                    "Oldest to newest, " +
                    window.timeline
                      .map((v) => (v === null ? "under review" : v ? "observed" : "missed"))
                      .join(", ")
                  }
                >
                  {window.timeline.map((v, i) => (
                    <i key={i} data-mark={v === null ? "pending" : v ? "yes" : "no"} />
                  ))}
                </div>
                <small>
                  {sample.eligible > 30 ? "Latest 30 opportunities" : "Oldest to newest"} · Filled
                  means observed · Outline means missed
                  {window.pending > 0 && " · Striped means under review"}
                </small>
              </div>
            )}
          </details>
          {window.pending > 0 && (
            <p role="status">
              {window.pending} under review. These still count in the total and are withheld from
              practice.
            </p>
          )}
          {example ? (
            <>
              <div className="fr-examples" role="group" aria-label="Choose an example">
                {examples.map((m) => (
                  <button
                    key={m.id}
                    aria-pressed={example.id === m.id}
                    onClick={() => setObserved(m.observed)}
                  >
                    {practiceFor(m, o.behavior)?.refused
                      ? "Check buyer decision"
                      : m.observed
                        ? "Observed"
                        : "Missed"}
                  </button>
                ))}
              </div>
              <Exchange
                sale={sales?.rows?.find((r) => r.id === example.callId && r.provider)}
                key={example.id}
                moment={example}
                objective={o}
                open={open}
              />
              {record &&
                phase === "followUp" &&
                !window.pending &&
                o.status !== "disputed" &&
                !practiceFor(example, o.behavior)?.refused && (
                  <Decision
                    key={example.id}
                    existing={sales?.rows?.find((r) => r.id === example.callId)?.decisions?.[0]}
                    save={(choice, why, minutes) => record(example, choice, why, minutes)}
                  />
                )}
            </>
          ) : (
            <p>No reviewable example in this period.</p>
          )}
        </>
      ) : (
        <p role="status">
          The original sample is no longer available for review. No substitute calls are shown.
        </p>
      )}
    </section>
  );
}

function Decision({
  save,
  existing,
}: {
  save: (choice: string, why: string, minutes: number) => Promise<void>;
  existing?: NonNullable<SaleRow["decisions"]>[number];
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  if (existing || saved)
    return (
      <p role="status">
        {existing
          ? "Decision · " +
            existing.decision +
            " · " +
            existing.reason.replaceAll("_", " ") +
            " · " +
            existing.minutes +
            " min prep"
          : "Decision saved"}
      </p>
    );
  return (
    <details>
      <summary>Record check-in</summary>
      <form
        className="sale-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          setBusy(true);
          setError("");
          try {
            await save(
              String(d.get("decision")),
              String(d.get("reason")),
              Number(d.get("minutes")),
            );
            setSaved(true);
          } catch (err) {
            setError(err instanceof Error ? err.message : "Refresh the focus before retrying.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Decision
          <select name="decision" required defaultValue="">
            <option value="">Choose</option>
            <option value="keep">Keep practicing</option>
            <option value="adjust">Adjust</option>
            <option value="stop">Stop</option>
          </select>
        </label>
        <label>
          Why
          <select name="reason" required defaultValue="">
            <option value="">Choose</option>
            <option value="repeat">Repeat example</option>
            <option value="new_context">New context</option>
            <option value="buyer_choice">Buyer choice</option>
            <option value="priority">Another priority</option>
            <option value="insufficient">Limited evidence</option>
          </select>
        </label>
        <label>
          Prep minutes
          <input name="minutes" type="number" min="0" max="480" required />
        </label>
        <label>
          <input type="checkbox" required /> We reviewed this exchange together.
        </label>
        <button className="fr-primary" disabled={busy} type="submit">
          Save decision
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}

function Exchange({
  moment: m,
  sale,
  objective: o,
  open,
}: {
  moment: Moment;
  sale?: SaleRow;
  objective: LiveObjective;
  open: (m: Moment) => void;
}) {
  const [practice, setPractice] = useState(false);
  const [draft, setDraft] = useState("");
  const [revealed, setRevealed] = useState(false);
  const drill = practiceFor(m, o.behavior);
  const canPractice = drill?.prompt && drill.suggestion;
  const reset = () => {
    setPractice(false);
    setDraft("");
    setRevealed(false);
  };
  return (
    <article className="fr-exchange">
      <header>
        <span>
          {date(m.at)} · {drill?.refused ? "Check eligibility" : m.observed ? "Observed" : "Missed"}
        </span>
        <button onClick={() => open(m)}>
          Open original exchange <ArrowUpRight size={15} />
        </button>
      </header>
      {practice && drill?.prompt ? (
        <>
          <blockquote>
            <b>Buyer</b>
            <span>{drill.prompt.text}</span>
          </blockquote>
          <label>
            How would you respond?
            <textarea
              autoComplete="off"
              spellCheck={false}
              value={draft}
              maxLength={1200}
              onChange={(e) => setDraft(e.target.value)}
              readOnly={revealed}
              rows={3}
            />
          </label>
          <small>Private · clears on exit</small>
          {revealed && (
            <div aria-live="polite">
              {!drill.refused && <Interpretation text={m.explanation} />}
              {drill.response && (
                <blockquote>
                  <b>Original reply</b>
                  <span>{drill.response.text}</span>
                </blockquote>
              )}
              <blockquote>
                <b>{drill.refused ? "Boundary" : "Try saying"}</b>
                <span>{drill.suggestion}</span>
              </blockquote>
              {drill.branch && (
                <blockquote>
                  <b>{drill.branch.when}</b>
                  <span>{drill.branch.line}</span>
                </blockquote>
              )}
              <p>
                {drill.refused
                  ? "Respect a clear refusal even if the call has a recorded outcome."
                  : "What would you keep in your reply? Check it against the saved rule above."}
              </p>
            </div>
          )}
          <footer>
            {!revealed ? (
              <button
                className="fr-primary"
                disabled={!draft.trim()}
                onClick={() => setRevealed(true)}
              >
                Compare replies
              </button>
            ) : (
              <button
                onClick={() => {
                  setDraft("");
                  setRevealed(false);
                }}
              >
                <RotateCcw size={14} /> Try again
              </button>
            )}
            <button onClick={reset}>End practice</button>
          </footer>
        </>
      ) : (
        <>
          {!drill?.refused && <Interpretation text={m.explanation} />}
          {drill?.ordered.length ? (
            drill.ordered.map((t) => (
              <blockquote key={t.turn_id}>
                <b>
                  {t.speaker === "customer"
                    ? "Buyer"
                    : t.speaker === "rep"
                      ? "Rep"
                      : "Speaker unclear"}
                </b>
                <span>{t.text}</span>
              </blockquote>
            ))
          ) : (
            <p>Open the original exchange to inspect the transcript.</p>
          )}
          {drill?.question && (
            <details>
              <summary>Review question</summary>
              <p>{drill.question}</p>
            </details>
          )}
          <footer>
            {canPractice && (
              <button className="fr-primary" onClick={() => setPractice(true)}>
                Practice this moment
              </button>
            )}
            <small>
              {sale ? (
                <DealLine row={sale} />
              ) : m.outcome && m.outcome !== "unknown" && m.recordedAt ? (
                "Manager recorded “" + m.outcome.replaceAll("_", " ") + "” · " + date(m.recordedAt)
              ) : (
                "No known outcome recorded"
              )}
            </small>
          </footer>
        </>
      )}
    </article>
  );
}
