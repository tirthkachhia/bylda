import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invokeEdge } from "@/lib/invokeEdge";
import type { Practice } from "../../../../supabase/functions/_shared/coaching/next-call-practice";
import {
  isScriptFeedbackReason,
  scriptFeedbackReasons,
  type ScriptFeedbackReason,
} from "../../../../supabase/functions/_shared/coaching/script-feedback";
import { Action, Go } from "../primitives";
import { useWorkspace } from "../context";
import { HandoffEvidence, PracticeScript } from "./PracticeScript";
import "./next-call-practice.css";

function practiceError(error: unknown, fallback: string) {
  return error instanceof Error && "code" in error && error.code === "MODEL_UNAVAILABLE"
    ? "AI practice is temporarily unavailable. Your assessment is saved."
    : fallback;
}
type Result = {
  state: "preview" | "available" | "ready" | "withheld" | "generating" | "unavailable";
  version?: number;
  shared?: boolean;
  useful?: boolean;
  reason?: ScriptFeedbackReason | null;
  canGenerate?: boolean;
  practice?: Practice;
  finding?: Practice["finding"];
};
function FindingOnly({
  finding,
  call,
  run,
}: {
  finding: NonNullable<Practice["finding"]>;
  call: string;
  run: string;
}) {
  return (
    <div className="b2-rehearsal">
      <p>
        <strong>{finding.coaching}</strong>
      </p>
      <p>{finding.need}</p>
      <p>{finding.next}</p>
      <HandoffEvidence finding={finding} call={call} run={run} />
      <small className="b2-meta">No verified rehearsal for this exchange.</small>
      {finding.evidence.length > 0 && (
        <Go area="call" id={call} view={"canonical:" + run + ":" + finding.evidence[0]}>
          Review the evidence
        </Go>
      )}
    </div>
  );
}
export function NextCallPractice({ call, run }: { call: string; run: string }) {
  const { service } = useWorkspace();
  const c = service.context!;
  const cache = useQueryClient();
  const queryKey = ["sales-context", c.organizationId, c.userId, "next-call", call, run];
  const request = (action: "read" | "generate", version?: number, signal?: AbortSignal) =>
    invokeEdge<Result>(
      "coaching-practice",
      { call_id: call, run_id: run, action, version },
      { retries: 0, timeoutMs: action === "generate" ? 75000 : 15000, signal },
    );
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) => request("read", undefined, signal),
    retry: false,
    gcTime: 0,
    refetchInterval: (q) => (q.state.data?.state === "generating" ? 4000 : false),
  });
  const write = useMutation({
    mutationFn: (version: number) => request("generate", version),
    retry: false,
    onSettled: () => cache.invalidateQueries({ queryKey }),
  });
  const rate = useMutation({
    mutationFn: async (feedback: { useful: boolean; reason?: ScriptFeedbackReason | null }) => {
      const r = await invokeEdge<{
        state: string;
        useful?: boolean;
        reason?: ScriptFeedbackReason | null;
      }>(
        "coaching-practice",
        { call_id: call, run_id: run, action: "rate", ...feedback },
        { retries: 0, timeoutMs: 15000 },
      );
      if (r.state !== "rated") throw Error("Refresh this review");
      return {
        useful: r.useful ?? feedback.useful,
        reason: r.reason === undefined ? feedback.reason : r.reason,
      };
    },
    retry: false,
    onSuccess: (feedback) =>
      cache.setQueryData<Result>(queryKey, (old) => (old ? { ...old, ...feedback } : old)),
  });
  const data = q.data;
  if (q.isPending)
    return (
      <p role="status" className="b2-meta">
        Checking for next-call practice…
      </p>
    );
  if (q.isError)
    return (
      <p className="b2-meta">
        Practice unavailable. <button onClick={() => void q.refetch()}>Retry</button>
      </p>
    );
  if (
    !data ||
    data.state === "unavailable" ||
    (data.state !== "available" &&
      !data.canGenerate &&
      !(data.state === "withheld" && data.finding))
  )
    return null;
  if (data.state === "preview")
    return <OfferPreview key={queryKey.join(":")} call={call} run={run} />;
  const practice = data.practice;
  const busy = write.isPending || data.state === "generating";
  return (
    <section className="b2-next-practice" aria-label="Next-call practice">
      <div className="b2-meta">
        {data.shared ? "From this call" : "Team profile v" + data.version} · Ungraded practice
      </div>
      <h3>Practice for the next call</h3>
      {busy ? (
        <p role="status">Writing and checking a practice question…</p>
      ) : data.state === "available" && practice ? (
        <>
          <PracticeScript key={data.version} practice={practice} call={call} run={run} />
          {data.shared && (
            <div className="b2-script-rating" role="group" aria-label="Rate this practice script">
              <span>Would you use this script?</span>
              {[true, false].map((useful) => (
                <button
                  key={String(useful)}
                  type="button"
                  disabled={rate.isPending}
                  aria-pressed={data.useful === useful}
                  onClick={() => rate.mutate({ useful, ...(useful ? { reason: null } : {}) })}
                >
                  {useful ? "Yes" : "No"}
                </button>
              ))}
              {data.useful === false && (
                <label className="b2-script-reason">
                  <span>
                    What didn’t work? <span className="b2-meta">(optional)</span>
                  </span>
                  <select
                    disabled={rate.isPending}
                    value={data.reason ?? ""}
                    onChange={(event) => {
                      const reason = event.currentTarget.value;
                      if (reason === "" || isScriptFeedbackReason(reason))
                        rate.mutate({ useful: false, reason: reason || null });
                    }}
                  >
                    <option value="">Choose a reason</option>
                    {Object.entries(scriptFeedbackReasons).map(([reason, label]) => (
                      <option key={reason} value={reason}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {rate.isPending ? (
                <span role="status">Saving…</span>
              ) : rate.isError ? (
                <span role="alert">Couldn’t save. Try again.</span>
              ) : (
                rate.isSuccess && <span role="status">Saved</span>
              )}
            </div>
          )}
        </>
      ) : data.state === "withheld" && data.finding ? (
        <FindingOnly finding={data.finding} call={call} run={run} />
      ) : data.state === "withheld" ? (
        <p>
          No script passed review for this call and team profile. Try another call with a clear rep
          question.
        </p>
      ) : (
        <>
          <p>
            Use a question from this call and your latest offer to rehearse with a new prospect. The
            saved assessment stays unchanged.
          </p>
          {write.isError && (
            <p role="alert">
              {practiceError(
                write.error,
                "Practice could not finish. Check the team profile and try again.",
              )}
            </p>
          )}
          <Action
            disabled={!data.version || q.isFetching}
            onClick={() => data.version && write.mutate(data.version)}
          >
            Generate practice
          </Action>
        </>
      )}
    </section>
  );
}

function OfferPreview({ call, run }: { call: string; run: string }) {
  const [offer, setOffer] = useState("");
  const preview = useMutation({
    mutationFn: () =>
      invokeEdge<Result>(
        "coaching-practice",
        { call_id: call, run_id: run, action: "preview", offer: offer.trim() },
        { retries: 0, timeoutMs: 75000 },
      ),
    retry: false,
    gcTime: 0,
  });
  return (
    <section className="b2-next-practice" aria-label="Next-call practice">
      <div className="b2-meta">Manager preview · Not saved</div>
      <h3>Practice for the next call</h3>
      <label className="b2-preview-offer">
        What do you sell?
        <input
          maxLength={120}
          type="text"
          autoComplete="off"
          placeholder="Product or service"
          value={offer}
          disabled={preview.isPending}
          onChange={(event) => {
            setOffer(event.target.value);
            preview.reset();
          }}
        />
      </label>
      {preview.isPending ? (
        <p role="status">Writing and checking your questions…</p>
      ) : preview.data?.practice ? (
        <PracticeScript practice={preview.data.practice} call={call} run={run} />
      ) : preview.data?.finding ? (
        <FindingOnly finding={preview.data.finding} call={call} run={run} />
      ) : (
        <>
          {preview.isError && (
            <p role="alert">
              {practiceError(
                preview.error,
                "Check the product name or refresh this call and try again.",
              )}
            </p>
          )}
          {preview.data && (
            <p role="status">No verified exercise for this offer. Try a different call.</p>
          )}
          <Action disabled={!offer.trim()} onClick={() => preview.mutate()}>
            Preview practice
          </Action>
        </>
      )}
    </section>
  );
}
