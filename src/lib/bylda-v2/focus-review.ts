import { suggestedScript } from "../../../supabase/functions/_shared/coaching/script-model";
import { practiceExchange } from "../../../supabase/functions/_shared/coaching/practice-script";
import type { Evidence } from "@/lib/coaching/behavior";
import type { LiveObjective, SourceMeasurement } from "./development-service";
import type { BehaviorKey } from "./types";
import { respectRefusal } from "../../../supabase/functions/_shared/coaching/refusal";

export type Moment = {
  id: string;
  runId: string;
  callId: string;
  repId: string;
  anchor: number;
  at: string;
  observed: boolean;
  outcome: string | null;
  recordedAt: string | null;
  explanation?: string | null;
  evidence: { script?: unknown; context: Evidence[]; buyer: Evidence[]; rep: Evidence[] };
};
export type ReviewWindow =
  | {
      state: "current";
      pending: number;
      protocols?: string[];
      timeline: (boolean | null)[];
      examples: Moment[];
      outcomeCalls: number;
    }
  | { state: "changed" };
export type FocusEvidence = Pick<
  LiveObjective,
  "id" | "version" | "scope" | "definitionId" | "behavior" | "baseline" | "followUp"
> & {
  definition: string;
  windows: { baseline: ReviewWindow; followUp?: ReviewWindow };
};
function sameSet(a?: string[], b?: string[]) {
  const sorted = [...(b ?? [])].sort();
  return (
    !!a?.length &&
    !!b &&
    a.length === b.length &&
    new Set(a).size === a.length &&
    new Set(b).size === b.length &&
    [...a].sort().every((x, i) => x === sorted[i])
  );
}
function sameSample(a: SourceMeasurement | null, b?: SourceMeasurement | null, live = false) {
  if (!a || !b) return a === b;
  return (
    a.definitionId === b.definitionId &&
    a.definitionVersion === b.definitionVersion &&
    a.observed === b.observed &&
    a.eligible === b.eligible &&
    a.calls === b.calls &&
    a.period?.start === b.period?.start &&
    (live || a.period?.end === b.period?.end) &&
    a.eventIds.length === a.eligible &&
    a.eventIds.length === b.eventIds.length &&
    a.eventIds.every((id, i) => b.eventIds[i] === id)
  );
}
export function matchesFocus(o: LiveObjective, data: FocusEvidence) {
  return (
    data.id === o.id &&
    data.version === o.version &&
    data.scope === o.scope &&
    data.definitionId === o.definitionId &&
    data.behavior === o.behavior &&
    sameSample(o.baseline, data.baseline) &&
    sameSample(
      o.followUp,
      data.followUp,
      o.status !== "completed" || o.scope === "personal_projection",
    )
  );
}
function adequate(m: SourceMeasurement) {
  return (
    m.sampleAdequate === true &&
    m.rateAvailable &&
    m.eligible >= 15 &&
    m.calls >= 3 &&
    [m.observed, m.eligible, m.calls].every(Number.isSafeInteger) &&
    m.calls <= m.eligible &&
    m.observed >= 0 &&
    m.observed <= m.eligible &&
    new Set(m.eventIds).size === m.eligible
  );
}
export function compareFocus(o: LiveObjective, data: FocusEvidence) {
  const a = data.baseline,
    b = data.followUp;
  const before = data.windows.baseline,
    after = data.windows.followUp;
  if (!matchesFocus(o, data) || before.state !== "current" || after?.state === "changed")
    return {
      reason: "The original evidence changed. Review the sources before drawing a conclusion.",
    };
  if (before.pending || after?.pending || o.status === "disputed")
    return { reason: "A finding is under review. Wait for the review before comparing periods." };
  if (
    [...before.examples, ...(after?.examples ?? [])].some(
      (m) => practiceFor(m, o.behavior)?.refused,
    )
  )
    return {
      reason:
        "A buyer may have declined. Check the original exchange and review whether it belongs in this sample before comparing periods.",
    };
  if (!b) return { reason: "Later calls will appear when observation starts." };
  if (!after || !adequate(a) || !adequate(b))
    return {
      reason:
        "Each period needs at least 15 eligible opportunities across 3 calls and must meet the saved rule’s minimum.",
    };
  if (
    (before.protocols || after.protocols) &&
    (before.protocols?.length !== 1 || !sameSet(before.protocols, after.protocols))
  )
    return { reason: "Review methods changed. Recheck both periods." };
  if (o.scope === "personal_projection")
    return { reason: "These counts cover your own calls. Your manager reviews the full plan." };
  if (o.status !== "completed" || b.eligible < o.targetEligible)
    return {
      reason:
        "Review the examples now. A comparison is available after a supported review is complete.",
    };
  const priorIds = new Set(a.eventIds);
  if (
    o.result?.conclusion !== "descriptive_comparison" ||
    !sameSample(a, o.result.baseline) ||
    !sameSample(b, o.result.followUp) ||
    !sameSet(a.cohortIds, b.cohortIds) ||
    !sameSet(a.cohortIds, o.participantIds) ||
    !sameSet(a.contextKeys, b.contextKeys) ||
    a.contextKeys.length !== 1 ||
    !a.definitionVersion ||
    a.definitionVersion !== b.definitionVersion ||
    a.definitionId !== o.definitionId ||
    b.definitionId !== o.definitionId ||
    b.eventIds.some((id) => priorIds.has(id)) ||
    !(
      Date.parse(a.period.start) < Date.parse(a.period.end) &&
      Date.parse(a.period.end) <= Date.parse(b.period.start) &&
      Date.parse(b.period.start) < Date.parse(b.period.end)
    )
  )
    return {
      reason:
        "The saved review does not support a comparison of these sources, people and time periods.",
    };
  const points = Number((100 * (b.observed / b.eligible - a.observed / a.eligible)).toFixed(1));
  return {
    points,
    reason: "This describes the calls reviewed. Other factors may explain the difference.",
  };
}

export function focusTask(o: LiveObjective, now = Date.now()) {
  const remaining = Math.max(0, o.targetEligible - (o.followUp?.eligible ?? 0));
  const due = Date.parse(o.activeWindowEnd);
  const waiting = due <= now;
  const self = o.scope === "personal_projection";
  switch (o.status) {
    case "disputed":
      return { priority: 0, title: "Resolve the disputed finding first" };
    case "draft":
      return {
        priority: 3,
        title: self ? "Waiting for manager review" : "Review this draft with the rep",
      };
    case "assigned":
      return {
        priority: 2,
        title:
          self && !o.acknowledged
            ? "Acknowledge your focus"
            : "Waiting for participants to acknowledge",
      };
    case "accepted":
      return {
        priority: 2,
        title: waiting
          ? "The observation window has expired"
          : self
            ? "Waiting for observation to start"
            : "Start observing later calls",
      };
    case "review":
      return {
        priority: 1,
        title: self
          ? "Review your examples with your manager"
          : "Decide whether to finish or keep observing",
      };
    case "completed":
      return { priority: 6, title: "Review the completed focus" };
    case "follow-up":
      return {
        priority: 2,
        title: self ? "Review your follow-up plan" : "Start follow-up monitoring",
      };
    default:
      if (!remaining)
        return {
          priority: 1,
          title: self
            ? "Bring these examples to your next check-in"
            : "Review the collected examples",
        };
      if (waiting) return { priority: 0, title: "The window ended below the planned sample" };
      return {
        priority: 4,
        title:
          remaining +
          " more " +
          (remaining === 1 ? "opportunity" : "opportunities") +
          " to reach the planned sample",
      };
  }
}
export function nextFocus(items: LiveObjective[], repId?: string | null) {
  const now = Date.now();
  return items
    .filter((o) => o.status !== "completed" && (!repId || o.participantIds.includes(repId)))
    .sort(
      (a, b) =>
        focusTask(a, now).priority - focusTask(b, now).priority ||
        Date.parse(a.activeWindowEnd) - Date.parse(b.activeWindowEnd),
    )[0];
}

const reviewQuestions: Partial<Record<BehaviorKey, string>> = {
  clarification:
    "Did the buyer already explain the concern, or did the rep need to ask before answering?",
  listening:
    "What did the buyer mean? Check whether the rep reflected that point and invited correction.",
  discovery:
    "Which need did the rep uncover? Look for an earlier explanation before judging this exchange.",
  "next-step":
    "Which specific action did the buyer accept? Check the end of the call for a change of mind.",
};
export function practiceFor(moment: Moment, behavior: BehaviorKey) {
  const exchange = practiceExchange(moment.evidence);
  if (!exchange) return null;
  const script = suggestedScript(behavior, exchange);
  const { ordered, refusal, prompt, response } = exchange;
  return {
    ordered,
    question: refusal
      ? "Did the rep acknowledge the decision and stop pitching?"
      : reviewQuestions[behavior],
    prompt: refusal ?? prompt,
    response: refusal ? undefined : response,
    suggestion: refusal ? respectRefusal : script?.line,
    branch: script?.branch,
    refused: !!refusal,
  };
}
