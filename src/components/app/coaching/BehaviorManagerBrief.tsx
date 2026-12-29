import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import {
  repBehaviorQuery,
  behaviorFeedbackQuery,
  comparableKey,
  BEHAVIOR_LABELS,
  timeLabel,
  latestBehaviorReviews,
  feedbackAllowsRecommendation,
} from "@/lib/coaching/behavior";
import { behaviorTrend } from "../../../../supabase/functions/_shared/coaching/behavior-trends";
import { FAMILIES } from "../../../../supabase/functions/_shared/coaching/behavior-intelligence";
import { coachingPreferencesQuery } from "@/lib/coaching/preferences";
import { RepPerformanceBreakdown } from "./RepPerformanceBreakdown";
import { requestCallSource, type SourceNavigationProps } from "@/lib/coaching/source-navigation";

export type BehaviorManagerBriefProps = SourceNavigationProps & {
  repId: string;
  initialTab?: "Overview" | "Evidence" | "Trends";
};
const trendLabels = {
  improving: "Improving",
  degrading: "Declining",
  unchanged: "No meaningful change",
  insufficient_evidence: "Not enough comparable evidence",
};

export function BehaviorManagerBrief({
  repId,
  onOpenCall,
  onOpenSource,
  initialTab = "Overview",
}: BehaviorManagerBriefProps) {
  const { currentOrgId } = useAuth();
  const [now] = useState(Date.now);
  const preferences = useQuery(coachingPreferencesQuery(currentOrgId ?? ""));
  const confidenceFloor = preferences.data?.confidence_floor ?? "high";
  const allowsCoaching = (confidence: string) =>
    confidence === "high" || (confidenceFloor === "medium" && confidence === "medium");
  const historyDays = preferences.data?.history_days ?? 60;
  const [tab, setTab] = useState<"Overview" | "Evidence" | "Trends">(initialTab);
  const q = useQuery(
    repBehaviorQuery(
      repId,
      new Date(now - historyDays * 86400_000).toISOString(),
      currentOrgId ?? undefined,
    ),
  );
  const feedback = useQuery(behaviorFeedbackQuery((q.data?.events ?? []).map((e) => e.id)));
  if (q.isPending)
    return (
      <p role="status" className="p-6 text-sm text-by-text-secondary">
        Loading behavioral history…
      </p>
    );
  if (q.error)
    return (
      <div role="alert" className="rounded-xl border border-by-border-engraved p-6 text-sm">
        Behavior history could not load.{" "}
        <button type="button" className="underline" onClick={() => void q.refetch()}>
          Retry
        </button>
      </div>
    );
  const { runs, events } = q.data ?? { runs: [], events: [] };
  if (!runs.length)
    return (
      <section className="rounded-xl border border-by-border-engraved p-8">
        <h2 className="text-lg">No call history to measure yet</h2>
      </section>
    );
  const byRun = new Map(runs.map((r) => [r.id, r]));
  const ready = !events.length || (!feedback.isPending && !feedback.error);
  const reviewsFor = (id: string) =>
    latestBehaviorReviews((feedback.data ?? []).filter((f) => f.event_id === id));
  const eligible = events.filter(
    (e) =>
      e.opportunity === "eligible" && reviewsFor(e.id).every((f) => f.accuracy !== "incorrect"),
  );
  const groups = FAMILIES.map((family) => {
    const selected = eligible.filter((e) => e.family === family);
    const trend = behaviorTrend(
      selected.map((e) => {
        const run = byRun.get(e.run_id),
          stage = e.assessment.stage,
          constraints = run?.analysis.context.constraints;
        const scope =
          run &&
          stage !== "unknown" &&
          constraints &&
          constraints !== "unknown" &&
          run.analysis.context.objective !== "unknown"
            ? JSON.stringify([comparableKey(run), stage, constraints.toLowerCase().trim()])
            : null;
        const labels = reviewsFor(e.id);
        return {
          id: e.id,
          call_id: e.call_id,
          occurred_at: run?.call_occurred_at ?? "",
          scope,
          eligible: true,
          reviewed: ready && labels.length > 0 && labels.every((l) => l.accuracy === "accurate"),
          result: e.result,
        };
      }),
      now,
    );
    return {
      family,
      selected,
      trend,
      unobservable: selected.filter((e) => e.result === "unobservable").length,
      strengths: selected.filter((e) => e.result === "strength"),
      concerns: selected.filter((e) => e.result === "concern" || e.result === "mixed"),
    };
  });
  const sharedLimit = ready && groups.every((g) => g.trend.state === "insufficient_evidence");
  const examples =
    tab === "Evidence"
      ? eligible
      : groups
          .flatMap((g) => [
            g.concerns.find((e) => feedbackAllowsRecommendation(reviewsFor(e.id))),
            g.strengths.find((e) => feedbackAllowsRecommendation(reviewsFor(e.id))),
          ])
          .filter((e): e is NonNullable<typeof e> => !!e);
  return (
    <section className="space-y-5" aria-label="Rep behavioral profile">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg">Behavioral profile</h2>
          <p className="mt-1 text-xs text-by-text-secondary">
            {runs.length} {runs.length === 1 ? "call" : "calls"} · Last {historyDays} days ·
            Selected moments
          </p>
        </div>
        <div
          role="group"
          aria-label="Rep profile view"
          className="inline-flex rounded-lg border border-by-border-engraved bg-by-surface-hover p-1"
        >
          {(["Overview", "Evidence", "Trends"] as const).map((item) => (
            <button
              type="button"
              key={item}
              aria-pressed={tab === item}
              onClick={() => setTab(item)}
              className={`rounded-md px-3 py-2 text-xs ${tab === item ? "bg-white shadow-sm" : "text-by-text-secondary"}`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      {feedback.error ? (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
          Reviewer feedback is unavailable. Recommendations and comparisons are withheld.{" "}
          <button type="button" onClick={() => void feedback.refetch()} className="underline">
            Retry
          </button>
        </p>
      ) : feedback.isPending && events.length > 0 ? (
        <p role="status" className="text-xs text-by-text-secondary">
          Loading reviewer evidence…
        </p>
      ) : null}
      {tab !== "Evidence" && (
        <div className="coaching-metrics grid gap-3 md:grid-cols-3">
          {groups.map((g) => (
            <article
              key={g.family}
              className="rounded-xl border border-by-border-engraved bg-by-surface-hover p-4"
            >
              <h3>{BEHAVIOR_LABELS[g.family]}</h3>
              {ready && g.selected.length > 0 && (
                <strong>
                  {g.selected.length} {g.selected.length === 1 ? "opportunity" : "opportunities"}
                </strong>
              )}
              {ready && (
                <p className="text-by-text-secondary">
                  {g.selected.length
                    ? [
                        g.strengths.length &&
                          g.strengths.length +
                            (g.strengths.length === 1 ? " strength" : " strengths"),
                        g.concerns.length && g.concerns.length + " mixed or concerning",
                        g.unobservable && g.unobservable + " unobservable",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : "No opportunities"}
                </p>
              )}
              {ready && !sharedLimit && g.selected.length > 0 && (
                <div>
                  <p className="font-medium">{trendLabels[g.trend.state]}</p>
                  {tab === "Trends" && g.trend.scope && (
                    <p className="mt-2 text-xs text-by-text-secondary">
                      {g.trend.current.successful}/{g.trend.current.judged} across{" "}
                      {g.trend.current.calls} calls · Previous 30 days {g.trend.previous.successful}
                      /{g.trend.previous.judged} across {g.trend.previous.calls} calls
                    </p>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {tab === "Trends" && sharedLimit && (
        <p className="b2-meta">Not enough comparable evidence for a trend.</p>
      )}
      {tab === "Overview" && ready && (
        <RepPerformanceBreakdown
          events={eligible.filter(
            (e) =>
              ["high", "medium"].includes(e.assessment.confidence) &&
              allowsCoaching(e.assessment.confidence) &&
              feedbackAllowsRecommendation(reviewsFor(e.id)),
          )}
          callCount={runs.length}
          days={historyDays}
        />
      )}
      {tab === "Trends" ? (
        <details className="text-sm leading-6 text-by-text-secondary">
          <summary className="cursor-pointer font-medium">How comparisons work</summary>
          <p className="mt-2 max-w-prose">
            Each 30-day period needs five reviewed opportunities across three calls. We compare
            similar situations using the same analysis rules. A change alone doesn’t prove coaching
            improved sales.
          </p>
        </details>
      ) : (
        ready && (
          <div className="space-y-3">
            <h3>{tab === "Evidence" ? "Call examples" : "Examples to review"}</h3>
            {examples.length ? (
              examples.map((e) => (
                <article
                  key={e.id}
                  className="rounded-xl border border-by-border-engraved p-4 text-[13px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-by-text-secondary">
                      {BEHAVIOR_LABELS[e.family]}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] ${e.result === "strength" ? "bg-emerald-100 text-emerald-900" : e.result === "unobservable" ? "bg-neutral-100" : "bg-amber-100 text-amber-900"}`}
                    >
                      {e.result}
                    </span>
                  </div>
                  <p className="mt-3 font-medium">{e.assessment.rep_behavior}</p>
                  <p className="mt-2 leading-6 text-by-text-secondary">
                    <strong className="font-medium">Buyer reaction:</strong>{" "}
                    {e.assessment.buyer_reaction}
                  </p>
                  <p className="mt-1 leading-6 text-by-text-secondary">
                    <strong className="font-medium">Observed progression:</strong>{" "}
                    {e.assessment.observed_progression}
                  </p>
                  {["high", "medium"].includes(e.assessment.confidence) &&
                    allowsCoaching(e.assessment.confidence) &&
                    feedbackAllowsRecommendation(reviewsFor(e.id)) && (
                      <p className="mt-2 leading-6">{e.assessment.coaching_action}</p>
                    )}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11px] text-by-text-tertiary">
                      Confidence {e.assessment.confidence} ·{" "}
                      {byRun.get(e.run_id)?.call_occurred_at
                        ? new Date(byRun.get(e.run_id)!.call_occurred_at).toLocaleDateString()
                        : "Call time unknown"}
                    </span>
                    {!onOpenSource ? (
                      <a
                        className="rounded-md border border-by-border-control px-3 py-2 text-xs"
                        href={`/app/crm/calls?callId=${encodeURIComponent(e.call_id)}&runId=${encodeURIComponent(e.run_id)}&eventId=${encodeURIComponent(e.id)}${e.evidence.rep[0] ? `&turnId=${e.evidence.rep[0].turn_id}` : ""}${e.start_s !== null ? `&at=${e.start_s}` : ""}`}
                      >
                        {e.start_s === null ? "Review source" : "Review at " + timeLabel(e.start_s)}{" "}
                        →
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled={!currentOrgId}
                        className="rounded-md border border-by-border-control px-3 py-2 text-xs disabled:opacity-40"
                        onClick={() => {
                          if (!currentOrgId) return;
                          void requestCallSource(
                            {
                              organizationId: currentOrgId,
                              repId,
                              callId: e.call_id,
                              startSeconds: e.start_s,
                              source: {
                                kind: "behavior",
                                runId: e.run_id,
                                eventId: e.id,
                                turnId: e.evidence.rep[0]?.turn_id,
                              },
                            },
                            { onOpenCall, onOpenSource },
                          ).catch((error) =>
                            toast.error(
                              error instanceof Error ? error.message : "Source unavailable",
                            ),
                          );
                        }}
                      >
                        {e.start_s === null ? "Review source" : "Review at " + timeLabel(e.start_s)}{" "}
                        →
                      </button>
                    )}
                  </div>
                </article>
              ))
            ) : (
              <p className="rounded-xl border border-by-border-engraved p-5 text-sm text-by-text-secondary">
                No eligible source-backed examples yet.
              </p>
            )}
          </div>
        )
      )}
    </section>
  );
}
