import { suggestedScript } from "../../../supabase/functions/_shared/coaching/script-model";
import { practiceExchange } from "../../../supabase/functions/_shared/coaching/practice-script";
import type { CanonicalExplorerRow, CanonicalObservation } from "./canonical";
import { behaviorLabels, type BehaviorKey } from "./types";
import {
  isBuyerRefusal,
  respectRefusal,
} from "../../../supabase/functions/_shared/coaching/refusal";
export const core = ["discovery", "clarification", "listening", "next-step"] as const;
export const counts = (v: { observed: number; eligible: number }) =>
  v.eligible ? v.observed + " of " + v.eligible : "No chances recorded";
export function ranked(rows: CanonicalExplorerRow[] = []) {
  return rows
    .filter((r) => r.behavior !== "premature")
    .sort(
      (a, b) =>
        (a.current.observed / a.current.eligible || (a.current.eligible ? 0 : 2)) -
          (b.current.observed / b.current.eligible || (b.current.eligible ? 0 : 2)) ||
        b.current.eligible - a.current.eligible,
    );
}
export const adequate = (s: CanonicalExplorerRow["current"]) =>
  s.sampleAdequate === true && s.eligible >= 15 && s.calls >= 3;
export const comparable = (row: CanonicalExplorerRow) =>
  row.comparable && adequate(row.current) && adequate(row.previous);
export const clean = (value: string) =>
  value
    .replace(/\b(?:at|in|on|during|from)\s+\(?turns?\s*#?\d+(?:\s*[-–,]\s*\d+)*\)?\s*,?\s*/gi, " ")
    .replace(/\s*\(?\bturns?\s*#?\d+(?:\s*[-–,]\s*\d+)*\)?/gi, "")
    .replace(/\b(?:without hesitation|immediately)\b/gi, "")
    .replace(/\s+([.,])/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[a-z]/, (letter) => letter.toUpperCase());
export const guidance = {
  discovery: {
    question: "Did the rep ask about the buyer’s needs before recommending something?",
    why: "The recommendation may miss the buyer’s main constraint.",
    alternative: "The buyer may have explained their needs earlier.",
    action:
      "Before recommending anything, ask “What would you most like to change about your current process?”",
    check: "In the next 5 chances to recommend a solution, check for a needs question first.",
    win: "You asked about the buyer’s needs.",
  },
  clarification: {
    question: "Did the rep ask about the concern before answering?",
    why: "An answer can miss what the buyer is worried about.",
    alternative: "The buyer may have wanted a direct factual answer.",
    action: "Before answering, ask “Which part of that concerns you most?”",
    check: "For the next 5 objections, check whether a question came before the answer.",
    win: "You clarified a concern before answering.",
  },
  listening: {
    question: "Did the rep reflect the buyer’s point and check their understanding?",
    why: "A misunderstanding can carry into the proposal.",
    alternative: "The buyer may have already confirmed what they meant.",
    action: "Repeat the buyer’s main point in your own words and ask “Did I get that right?”",
    check: "For the next 5 needs or concerns, check for a specific reflection and follow-up.",
    win: "You checked your understanding.",
  },
  "next-step": {
    question: "Did both sides agree on a specific next step?",
    why: "An unclear handoff may leave both sides waiting.",
    alternative: "The buyer may need time to decide.",
    action: "If the buyer wants to continue, agree on who will do what and when.",
    check:
      "For the next 5 proposed follow-ups, check for a specific action and explicit agreement.",
    win: "You confirmed a next step with the buyer.",
  },
};
export function coachingFor(item: CanonicalObservation) {
  const guide = guidance[item.behavior_key as keyof typeof guidance];
  const turns = [...item.evidence.context, ...item.evidence.rep, ...item.evidence.buyer];
  const script = suggestedScript(item.behavior_key, practiceExchange(item.evidence));
  const refused = turns.some((t) => t.speaker === "customer" && isBuyerRefusal(t.text));
  return {
    ...guide,
    refused,
    script,
    observationId: item.id,
    label: behaviorLabels[item.behavior_key],
    why: refused
      ? "The buyer has declined. Respect their decision."
      : script?.stop
        ? "The buyer needs to end the conversation."
        : item.observed
          ? "This is an example to repeat when the same situation comes up."
          : guide.why,
    action: refused
      ? respectRefusal
      : script?.stop
        ? "Let the buyer go without asking for another commitment."
        : guide.action,
    check: refused
      ? "On the next 5 clear refusals, check that the rep stops pitching."
      : script?.stop
        ? "Did the rep give the buyer space to leave?"
        : (script?.check ?? guide.check),
    turns: [...new Map(turns.map((t) => [t.turn_id, t])).values()].sort(
      (a, b) => a.turn_id - b.turn_id,
    ),
  };
}
export function prioritize(items: CanonicalObservation[], key?: BehaviorKey) {
  return items
    .filter((i) => i.behavior_key !== "premature")
    .sort(
      (a, b) =>
        Number(b.behavior_key === key) - Number(a.behavior_key === key) ||
        Number(a.observed) - Number(b.observed) ||
        a.anchor - b.anchor,
    );
}
