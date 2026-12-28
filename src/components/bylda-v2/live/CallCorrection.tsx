import { useEffect, useRef, useState, type ReactNode } from "react";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { invokeEdge } from "@/lib/invokeEdge";
import { time } from "@/lib/bylda-v2/format";
import type { ConversationReview } from "../../../../supabase/functions/_shared/coaching/conversation-review";
import { Go } from "../primitives";
import { useWorkspace } from "../context";
import "./call-correction.css";

type Stage = NonNullable<ConversationReview["stages"]>[number];
type CallRef = { call: string; run: string };
function request(
  { call, run }: CallRef,
  signal: AbortSignal,
  generate?: { stage: Stage["id"]; version: number },
) {
  return invokeEdge<ConversationReview>(
    "coaching-practice",
    {
      call_id: call,
      run_id: run,
      kind: "conversation",
      action: generate ? "generate" : "read",
      ...generate,
    },
    { retries: 0, timeoutMs: generate ? 75000 : 15000, signal },
  );
}

export function CallCorrection({
  call,
  run,
  children,
}: {
  call: string;
  run: string | null;
  children?: ReactNode;
}) {
  const c = useWorkspace().service.context!;
  const queryKey = [
    "sales-context",
    c.organizationId,
    c.userId,
    "call-correction",
    call,
    run ?? "",
  ];
  const q = useQuery({
    queryKey,
    queryFn: run ? ({ signal }) => request({ call, run }, signal) : skipToken,
    gcTime: 0,
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.stages?.some((stage) => stage.state === "generating") ? 4000 : false,
  });
  const data = q.data;
  const manager = data?.canGenerate === true;
  const stages = data?.state === "available" ? data.stages : undefined;
  const visible = manager
    ? stages
    : stages?.filter((stage) => stage.state === "available" && stage.correction);
  return (
    <>
      {run && q.isError && (
        <p className="b2-meta">
          Call coaching unavailable. <button onClick={() => void q.refetch()}>Retry</button>
        </p>
      )}
      {run && !q.isError && visible && visible.length > 0 && (
        <StageReview
          key={JSON.stringify([queryKey, data?.version, manager])}
          call={call}
          run={run}
          queryKey={queryKey}
          stages={visible}
          version={data?.version}
          manager={manager}
          refreshing={q.isFetching}
        />
      )}
      {children}
      {run && !q.isError && data?.state === "setup" && manager && (
        <StagePreview key={JSON.stringify(queryKey)} call={call} run={run} queryKey={queryKey} />
      )}
    </>
  );
}

function previewRequest(
  { call, run }: CallRef,
  offer: string,
  signal: AbortSignal,
  stage?: Stage["id"],
) {
  return invokeEdge<ConversationReview & { preview?: boolean }>(
    "coaching-practice",
    {
      call_id: call,
      run_id: run,
      kind: "conversation",
      action: "preview",
      offer,
      stage,
    },
    { retries: 0, timeoutMs: stage ? 75000 : 15000, signal },
  );
}

function StagePreview(props: CallRef & { queryKey: string[] }) {
  const [offer, setOffer] = useState("");
  const [stages, setStages] = useState<Stage[]>();
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function start() {
    if (pending.current || !offer.trim()) return;
    const controller = new AbortController();
    pending.current = controller;
    setChecking(true);
    setError(false);
    try {
      const r = await previewRequest(props, offer.trim(), controller.signal);
      if (!r.preview || !r.stages?.length) throw Error();
      if (!controller.signal.aborted) setStages(r.stages);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setChecking(false);
      pending.current = null;
    }
  }
  if (stages)
    return (
      <>
        <StageReview
          {...props}
          stages={stages}
          manager
          refreshing={false}
          preview={{ offer: offer.trim(), update: setStages }}
        />
        <button className="b2-link" type="button" onClick={() => setStages(undefined)}>
          Change offer
        </button>
      </>
    );
  return (
    <section className="b2-correction" aria-label="Call coaching">
      <h3>Preview conversation coaching</h3>
      <form
        className="b2-stage-preview"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <input
          aria-label="Offer for conversation preview"
          required
          maxLength={120}
          value={offer}
          disabled={checking}
          onChange={(e) => setOffer(e.target.value)}
          placeholder="What do you sell?"
        />
        <button type="submit" className="b2-button b2-primary" disabled={checking || !offer.trim()}>
          {checking ? "Checking…" : "Preview stages"}
        </button>
      </form>
      {error && (
        <p role="alert">
          Couldn’t preview this call. Use a short product name or refresh and try again.
        </p>
      )}
      <p className="b2-meta">Private preview · Unsaved</p>
      <a className="b2-link" href="/app/settings?tab=sales-context">
        Set up team coaching ›
      </a>
    </section>
  );
}

type ReviewProps = CallRef & {
  queryKey: string[];
  stages: Stage[];
  version?: number;
  manager: boolean;
  refreshing: boolean;
  preview?: { offer: string; update: (stages: Stage[]) => void };
};
function StageReview({
  call,
  run,
  queryKey,
  stages,
  version,
  manager,
  refreshing,
  preview,
}: ReviewProps) {
  const cache = useQueryClient();
  const [selected, setSelected] = useState<Stage["id"]>();
  const [checking, setChecking] = useState<Stage["id"]>();
  const [failed, setFailed] = useState<string>();
  const [offline, setOffline] = useState(false);
  const batch = useRef<AbortController | null>(null);
  useEffect(() => () => batch.current?.abort(), []);

  const ready = stages.filter((stage) => stage.state === "ready");
  const running = stages.find((stage) => stage.id === checking || stage.state === "generating");
  const active =
    stages.find((stage) => stage.id === selected) ??
    stages.find((stage) => stage.state === "available") ??
    running ??
    ready[0] ??
    stages[0];
  const item = active.state === "available" ? active.correction : undefined;
  const disabled = !!running || refreshing || (!version && !preview);

  async function review(queue: Stage[]) {
    if (!manager || batch.current || disabled || (!version && !preview)) return;
    const controller = new AbortController();
    batch.current = controller;
    const { signal } = controller;
    setFailed(undefined);
    setOffline(false);
    let current = queue[0];
    try {
      // Each response contains the whole review. Publish it before starting
      // the next stage so an interruption never discards a saved stage.
      let transient = stages;
      for (current of queue) {
        if (preview) {
          if (signal.aborted) return;
          setChecking(current.id);
          const result = await previewRequest({ call, run }, preview.offer, signal, current.id);
          if (signal.aborted) return;
          if (!result.preview || !result.stages?.some((s) => s.id === current.id)) throw Error();
          transient = result.stages.map((s) =>
            s.id !== current.id && s.state === "ready"
              ? (transient.find((t) => t.id === s.id) ?? s)
              : s,
          );
          preview.update(transient);
          continue;
        }
        if (!version) return;
        const latest = cache.getQueryData<ConversationReview>(queryKey);
        if (signal.aborted || !latest?.canGenerate || latest.version !== version) break;
        if (!latest.stages?.some((s) => s.id === current.id && s.state === "ready")) continue;
        setChecking(current.id);
        const result = await request({ call, run }, signal, { version, stage: current.id });
        if (signal.aborted) return;
        // A profile edit or dispute can refresh the review while a model
        // request is running. Let that read win and fetch the saved result.
        const state = cache.getQueryState<ConversationReview>(queryKey);
        if (state?.data !== latest || state.isInvalidated || state.fetchStatus !== "idle") {
          await cache.invalidateQueries({ queryKey, exact: true });
          return;
        }
        cache.setQueryData(queryKey, result);
        if (result.stages?.some((s) => s.state === "generating")) break;
      }
    } catch (error) {
      if (signal.aborted) return;
      setOffline(error instanceof Error && "code" in error && error.code === "MODEL_UNAVAILABLE");
      setFailed(current.label);
      if (!preview) await cache.invalidateQueries({ queryKey, exact: true });
    } finally {
      if (!signal.aborted) setChecking(undefined);
      batch.current = null;
    }
  }

  return (
    <section className="b2-correction" aria-label="Call coaching">
      <div className="b2-correction-head">
        <div>
          <div className="b2-meta">
            {preview
              ? "Private preview · " + preview.offer
              : "Call coaching · Team profile v" + version}
          </div>
          <h3>Conversation review</h3>
        </div>
        {manager && ready.length > 0 && (
          <button
            className="b2-button b2-primary"
            type="button"
            data-action="review-all"
            disabled={disabled}
            onClick={() => void review(ready)}
          >
            Review all ready stages
          </button>
        )}
      </div>
      <div className="b2-correction-stages" role="group" aria-label="Conversation stages">
        {stages.map((stage) => (
          <button
            type="button"
            key={stage.id}
            aria-pressed={stage === active}
            data-stage={stage.id}
            onClick={() => setSelected(stage.id)}
          >
            <span>{stage.label}</span>
            <small>{stage.id === running?.id ? "Checking…" : stageStatus(stage)}</small>
          </button>
        ))}
      </div>
      {running && (
        <p role="status">Reviewing {running.label.toLowerCase()} against the transcript…</p>
      )}
      {failed && !running && (
        <p role="alert">
          {offline ? (
            "AI coaching is temporarily unavailable."
          ) : (
            <>We couldn’t finish the review for {failed}.</>
          )}{" "}
          {preview ? "This preview is unsaved." : "Completed stages are saved."}{" "}
          {offline ? "Try again later." : "Review the remaining stages to try again."}
        </p>
      )}
      <div className="b2-correction-detail" data-feedback-stage={active.id}>
        {item ? (
          <Feedback
            call={call}
            run={run}
            item={item}
            previous={manager ? active.previous : undefined}
          />
        ) : active.state === "ready" && active !== running ? (
          <>
            <p>
              Check this part of the call against the transcript and tailor the wording to your
              team’s offer and playbook.
            </p>
            {ready.length > 1 && (
              <button
                type="button"
                className="b2-button"
                data-action="review-stage"
                disabled={disabled}
                onClick={() => void review([active])}
              >
                Review this stage
              </button>
            )}
          </>
        ) : active.state === "no_match" || active.state === "withheld" ? (
          <p>
            {stageExplanation(active).detail}{" "}
            {active.state === "no_match"
              ? "This doesn’t count against the rep."
              : "The saved grade stays unchanged."}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function stageExplanation({ state, reason }: Stage) {
  switch (reason) {
    case "refusal":
      return {
        label: "Possible refusal",
        detail:
          "The buyer appeared to decline. We skipped sales suggestions to respect that choice.",
      };
    case "uncertain_stop":
      return {
        label: "Unclear reply",
        detail: "The buyer’s reply may mean they wanted to stop. We only considered earlier turns.",
      };
    case "graded":
      return {
        label: "In call grade",
        detail:
          "The call grade already covers this exchange. Check the original assessment for context.",
      };
    case "screened":
      return {
        label: "Filtered",
        detail: "The exchange didn’t pass the privacy or transcript quality checks for coaching.",
      };
    case "evidence":
      return {
        label: "Unconfirmed",
        detail: "We couldn’t confirm the proposed observation from the transcript.",
      };
    case "wording":
      return {
        label: "No suitable line",
        detail: "We couldn’t find wording that fit this exchange and the team profile.",
      };
    case "verification":
      return {
        label: "Unverified",
        detail:
          "The suggested line didn’t pass the final check for safety, relevance and natural wording.",
      };
    case "changed":
      return {
        label: "Out of date",
        detail: "The saved feedback no longer matches the exchange selected for this stage.",
      };
    case "no_signal":
    default:
      return state === "withheld"
        ? {
            label: "Unverified",
            detail: "We couldn’t verify the feedback and suggested wording for this stage.",
          }
        : {
            label: "No match",
            detail: "We couldn’t identify a clear exchange to review for this stage.",
          };
  }
}

function stageStatus(stage: Stage) {
  switch (stage.state) {
    case "available":
      return stage.correction?.strength
        ? "Strength"
        : stage.correction?.kind === "clarification"
          ? "Clarify"
          : "Improve";
    case "ready":
      return "Ready";
    case "generating":
      return "Checking…";
    case "no_match":
    case "withheld":
      return stageExplanation(stage).label;
  }
}

function Feedback({
  call,
  run,
  item,
  previous,
}: CallRef & { item: NonNullable<Stage["correction"]>; previous?: Stage["previous"] }) {
  return (
    <>
      <div className="b2-correction-source">
        {item.buyer !== null && (
          <>
            <Go area="call" id={call} view={"canonical:" + run + ":" + item.buyer}>
              Buyer{item.buyerTime !== null ? " · " + time(item.buyerTime) : ""}
            </Go>
            <p>{item.cue}</p>
          </>
        )}
        <Go area="call" id={call} view={"canonical:" + run + ":" + item.rep}>
          Rep{item.repTime !== null ? " · " + time(item.repTime) : ""}
        </Go>
        {item.kind && (
          <small className="b2-meta">
            {item.kind === "clarification" ? "Clarification opportunity" : "Objection handling"}
          </small>
        )}
        <p>{item.mistake}</p>
      </div>
      <div className="b2-correction-rewrite">
        <h4>{item.strength ? "Another way to say it" : "Say this instead"}</h4>
        <blockquote>{item.line}</blockquote>
        <small>{item.guided ? "Current offer and team playbook" : "Current offer"}</small>
      </div>
      <p>
        <strong>Why it matters</strong> {item.why}
      </p>
      {previous && (
        <div className="b2-correction-before">
          <strong>Previous suggestion · v{previous.version}</strong>
          <p>
            {previous.line === item.line
              ? "Same wording as the current suggestion."
              : previous.line}
          </p>
        </div>
      )}
      <small className="b2-meta">
        AI coaching · {item.model} · Check the transcript for context. The saved grade stays
        unchanged.
      </small>
    </>
  );
}
