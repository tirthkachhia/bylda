import type { DevelopmentObjective, ObjectiveStatus, Measurement } from "./types";
const transitions: Record<ObjectiveStatus, ObjectiveStatus[]> = {
  draft: ["assigned"],
  assigned: ["accepted", "disputed"],
  accepted: ["observing", "disputed"],
  observing: ["review", "disputed"],
  review: ["completed", "observing", "disputed"],
  completed: ["follow-up"],
  "follow-up": ["monitoring", "observing"],
  monitoring: ["review"],
  disputed: ["review"],
};
export function canTransition(objective: DevelopmentObjective, next: ObjectiveStatus) {
  if (!transitions[objective.status].includes(next)) return false;
  if (
    next === "completed" &&
    (!Number.isSafeInteger(objective.targetEligible) ||
      objective.targetEligible <= 0 ||
      rate(objective.followUp) === null ||
      (objective.followUp?.eligible ?? 0) < objective.targetEligible)
  )
    return false;
  if (next === "review" && objective.status === "observing")
    return (objective.followUp?.eligible ?? 0) >= objective.targetEligible;
  return true;
}
export function transitionObjective(
  objective: DevelopmentObjective,
  next: ObjectiveStatus,
  at: string,
) {
  if (!canTransition(objective, next))
    throw new Error("This objective is not ready for that transition.");
  return {
    ...objective,
    status: next,
    version: objective.version + 1,
    history: [...objective.history, { status: next, at }],
  };
}
export function rate(value: Measurement | null): number | null {
  if (
    !value ||
    !Number.isFinite(value.eligible) ||
    !Number.isFinite(value.observed) ||
    value.eligible <= 0 ||
    value.observed < 0 ||
    value.observed > value.eligible
  )
    return null;
  return value.observed / value.eligible;
}
export function independentPeriods(a: Measurement, b: Measurement) {
  return a.period.end < b.period.start || b.period.end < a.period.start;
}
