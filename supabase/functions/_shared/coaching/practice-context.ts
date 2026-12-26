import type { Evidence } from "./behavior-intelligence.ts";
import { screenedField } from "./sales-context.ts";

// The selector can point to a task, never prescribe language or pass through a quote.
// Prefer tasks the buyer brought up over tasks that only appeared in a pitch.
const tasks = [
  ["training someone to run payroll", /\b(?:train(?:ing)?|teach)\b/i],
  ["adding new hires to payroll", /\b(?:hir(?:e|es|ing)|onboard\w*)\b/i],
  ["updating payroll when benefits change", /\b(?:benefits?|retirement|pension|insurance)\b/i],
  ["reviewing payroll costs", /\b(?:fees?|costs?|price|pricing|rates?|savings|quotes?)\b/i],
  ["getting help with payroll questions", /\b(?:support|customer service|getting back to)\b/i],
  [
    "checking recorded hours before payday",
    /\b(?:time ?clocks?|time ?cards?|clocks?|timekeeping|time tracking|hours)\b/i,
  ],
  ["keeping payroll in sync with employee records", /\b(?:hr|human resources|employee records)\b/i],
  ["handling payroll taxes", /\b(?:taxes|tax)\b/i],
  ["preparing for the next pay run", /\bpayroll\b/i],
] as const;

export function practiceTasks(source: Evidence[], offer: string) {
  if (!/\bpayroll\b/i.test(offer)) return [];
  const screened = source.filter(
    (t) =>
      t.speaker !== "unknown" &&
      t.text.length <= 550 &&
      screenedField(t.text) &&
      !/(?:\d[ .()-]*){4}/.test(t.text),
  );
  if (!screened.some((t) => /\bpayroll\b/i.test(t.text))) return [];
  const ranked = tasks
    .map(([task, pattern]) => ({
      task,
      score: screened.reduce(
        (s, t) => s + (pattern.test(t.text) ? (t.speaker === "customer" ? 4 : 1) : 0),
        0,
      ),
    }))
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((t) => t.task);
  return ranked.length > 1 ? ranked.filter((t) => t !== "preparing for the next pay run") : ranked;
}

export function practiceAngle(tasks: string[], requested: unknown) {
  return tasks.find((t) => t === requested);
}
