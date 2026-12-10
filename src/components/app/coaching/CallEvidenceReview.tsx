import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { BEHAVIOR_LABELS, timeLabel } from "@/lib/coaching/behavior";
import type { BehaviorAnalysis, BehaviorEvent, Evidence } from "@/lib/coaching/types";
import { selectBehaviorMoments } from "../../../../supabase/functions/_shared/coaching/behavior-intelligence";

const stageLabels: Record<BehaviorEvent["stage"], string> = {
  discovery: "Discovery",
  recommendation: "Recommendation",
  decision: "Decision",
  application: "Application",
  follow_up: "Follow-up",
  service: "Service",
  unknown: "Other",
};

export function CallEvidenceReview({
  analysis,
  mode,
  event,
  canRecommend,
  onChoose,
  onOpenTranscript,
  onOpenBehaviors,
  review,
}: {
  analysis: BehaviorAnalysis;
  mode: "overview" | "analysis";
  event?: BehaviorEvent;
  canRecommend: (key: string) => boolean;
  onChoose: (key: string) => void;
  onOpenTranscript?: (evidence: Evidence) => void;
  onOpenBehaviors?: () => void;
  review?: ReactNode;
}) {
  const overview = mode === "overview";
  const chronological = [...analysis.events].sort(
    (a, b) => (a.rep_evidence[0]?.turn_id ?? Infinity) - (b.rep_evidence[0]?.turn_id ?? Infinity),
  );
  const keyMoments = selectBehaviorMoments(
    chronological
      .filter((item) => item.rep_evidence.length && item.result !== "unobservable")
      .sort((a, b) => (a.coaching_priority ?? 3) - (b.coaching_priority ?? 3)),
    4,
  );
  const highlights = chronological.filter((item) => keyMoments.includes(item) || item === event);
  const end = analysis.final_state;
  const action =
    event &&
    (event.confidence === "medium" || event.confidence === "high") &&
    canRecommend(event.occurrence_key)
      ? event.coaching_action.trim()
      : "";
  const stages = chronological.filter(
    (item, index) =>
      item.stage !== "unknown" &&
      chronological.findIndex((candidate) => candidate.stage === item.stage) === index,
  );
  const time = (item: BehaviorEvent) => timeLabel(item.rep_evidence[0]?.start_s ?? null);
  const sources = event
    ? [...event.context_evidence, ...event.rep_evidence, ...event.buyer_evidence]
        .filter(
          (item, index, all) =>
            all.findIndex((candidate) => candidate.turn_id === item.turn_id) === index,
        )
        .sort((a, b) => a.turn_id - b.turn_id)
    : [];

  return (
    <div className={`b2-evidence-review ${overview ? "is-overview" : ""}`}>
      {overview && (
        <aside className="b2-conversation-structure">
          <h2>Conversation structure</h2>
          {stages.length ? (
            <ul>
              {stages.map((stage) => (
                <li key={stage.stage}>
                  <button type="button" onClick={() => onChoose(stage.occurrence_key)}>
                    <time>{time(stage)}</time>
                    <span>{stageLabels[stage.stage]}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="b2-meta">No supported stages to display.</p>
          )}
          <dl>
            <dt>Outcome</dt>
            <dd>
              {end.evidence.length && end.verification !== "unknown" ? (
                <>
                  {end.verification === "rep_reported" && <span>Rep reported · </span>}
                  {end.label}
                </>
              ) : (
                "Outcome unconfirmed"
              )}
            </dd>
            <dt>Transcript coverage</dt>
            <dd>
              {analysis.coverage.analyzed_turns} of {analysis.coverage.total_turns} turns
            </dd>
          </dl>
        </aside>
      )}
      <section className="b2-evidence-findings">
        <h2>{overview ? "What happened" : "Behavior evidence"}</h2>
        {overview ? (
          highlights.length ? (
            <ul className="b2-call-observations">
              {highlights.map((item) => (
                <li key={item.occurrence_key}>
                  <button
                    type="button"
                    aria-pressed={item === event}
                    onClick={() => onChoose(item.occurrence_key)}
                  >
                    <time>{time(item)}</time>
                    <span>
                      <strong>{BEHAVIOR_LABELS[item.family]}</strong>
                      {item.rep_behavior}
                    </span>
                  </button>
                  {!!item.buyer_evidence.length && item.buyer_reaction && (
                    <p>
                      <span>Buyer</span>
                      {item.buyer_reaction}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="b2-meta">This call has no validated behavioral moments.</p>
          )
        ) : (
          <div className="b2-table-scroll b2-call-behavior-table">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Observed action</th>
                  <th>Buyer reaction</th>
                  <th>Behavior</th>
                  <th>Assessment</th>
                </tr>
              </thead>
              <tbody>
                {chronological.map((item) => (
                  <tr key={item.occurrence_key} aria-selected={item === event}>
                    <td>
                      <button
                        className="b2-link"
                        type="button"
                        aria-label={`Select ${BEHAVIOR_LABELS[item.family]} at ${time(item)}`}
                        aria-pressed={item === event}
                        onClick={() => onChoose(item.occurrence_key)}
                      >
                        {time(item)}
                      </button>
                    </td>
                    <td>{item.rep_behavior}</td>
                    <td>{item.buyer_evidence.length ? item.buyer_reaction : "—"}</td>
                    <td>{BEHAVIOR_LABELS[item.family]}</td>
                    <td>
                      {item.opportunity === "not_applicable"
                        ? "Not applicable"
                        : item.opportunity === "unknown" || item.result === "unobservable"
                          ? "Insufficient evidence"
                          : item.result}
                    </td>
                  </tr>
                ))}
                {!chronological.length && (
                  <tr>
                    <td colSpan={5}>No validated behavioral moments.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {!!sources.length && (
          <div className="b2-call-passage">
            <h3>{overview ? "Selected exchange" : "Transcript excerpt"}</h3>
            {sources.slice(0, overview ? 3 : undefined).map((item) => (
              <div key={item.turn_id} className="b2-call-source-line" data-speaker={item.speaker}>
                <button
                  type="button"
                  className="b2-link"
                  onClick={() => onOpenTranscript?.(item)}
                  aria-label={`Open transcript at ${timeLabel(item.start_s)}`}
                >
                  <time>{timeLabel(item.start_s)}</time>
                </button>
                <span>{item.speaker === "customer" ? "Buyer" : item.speaker}</span>
                <blockquote>{item.text}</blockquote>
              </div>
            ))}
          </div>
        )}
        {overview && (
          <button type="button" className="b2-link" onClick={onOpenBehaviors}>
            See all behaviors <ArrowUpRight size={13} aria-hidden="true" />
          </button>
        )}
      </section>
      <aside
        className="b2-inspector b2-call-coaching"
        aria-label="Coaching for the selected exchange"
      >
        <h2>{event ? BEHAVIOR_LABELS[event.family] : "Coaching focus"}</h2>
        {event ? (
          <>
            <p className="b2-meta">Selected exchange · {time(event)}</p>
            {action && (
              <div className="b2-call-next-action">
                <h3>
                  {event.result === "strength"
                    ? "Repeat on your next call"
                    : "Try on your next call"}
                </h3>
                <p>{action}</p>
                <p className="b2-meta">
                  On the next similar call, review the matching exchange to check whether you used
                  this adjustment.
                </p>
              </div>
            )}
            {!action && (
              <p className="b2-meta">Review this exchange before choosing an adjustment.</p>
            )}
            {event.interpretation && (
              <>
                <h3>What this may suggest</h3>
                <p>{event.interpretation}</p>
              </>
            )}
            <details>
              <summary>Context and limits</summary>
              {event.context && <p>{event.context}</p>}
              {event.observed_progression && <p>{event.observed_progression}</p>}
              {event.alternative_explanation && <p>{event.alternative_explanation}</p>}
              {event.limitations.map((limit, index) => (
                <p key={index}>{limit}</p>
              ))}
              <p className="b2-meta">
                {event.confidence} confidence · {event.opportunity.replaceAll("_", " ")}
              </p>
            </details>
            {review}
          </>
        ) : (
          <p className="b2-meta">Coaching appears when there is a supported exchange to review.</p>
        )}
      </aside>
    </div>
  );
}
