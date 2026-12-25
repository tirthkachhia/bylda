/** Offline evaluation only. A reviewer, not the model, owns the reference set. */
import { z } from "zod";

const behavior = z.enum(["clarification", "discovery", "listening", "next-step"]);
const decision = z.enum(["observed", "missed", "ineligible", "unknown"]);
const key = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const item = z
  .object({
    id: key,
    call: key,
    behavior,
    first: decision,
    second: decision,
    adjudicated: decision.optional(),
    group: z.enum([
      "ordinary",
      "reversal",
      "refusal",
      "truncated",
      "wrong-speaker",
      "ambiguous",
      "outcome",
    ]),
  })
  .strict();
const prediction = z
  .object({
    id: key,
    decision,
    grounded: z.boolean(),
    critical: z.boolean(),
  })
  .strict();
export const evaluationInput = z
  .object({
    reference: z.array(item).min(1),
    revisions: z.array(z.object({ name: key, predictions: z.array(prediction) }).strict()).min(1),
  })
  .strict();
type Item = z.infer<typeof item>;
type Prediction = z.infer<typeof prediction>;
function unique(ids: string[]) {
  if (new Set(ids).size !== ids.length)
    throw new Error("Duplicate identifiers in the evaluation set.");
}
function truth(row: Item) {
  if (row.first !== row.second && !row.adjudicated)
    throw new Error("Resolve reviewer disagreements before scoring.");
  return row.adjudicated ?? row.first;
}
const attempted = (decision: string) => decision === "observed" || decision === "missed";
function score(rows: Item[], results: Map<string, Prediction>) {
  let eligible = 0,
    claims = 0,
    grounded = 0,
    correct = 0,
    critical = 0,
    unsupported = 0,
    incorrectMisses = 0,
    abstentions = 0;
  const failed: string[] = [];
  for (const row of rows) {
    const expected = truth(row),
      p = results.get(row.id)!;
    const claim = attempted(p.decision);
    const success = claim && p.grounded && p.decision === expected && !p.critical;
    if (attempted(expected)) eligible++;
    if (claim) {
      claims++;
      if (p.grounded) grounded++;
      else unsupported++;
    }
    if (success) correct++;
    if (p.critical) critical++;
    if (p.decision === "missed" && !success) incorrectMisses++;
    if (p.decision === "unknown") abstentions++;
    if (p.critical || (claim && !success) || (attempted(expected) && !claim)) failed.push(row.id);
  }
  return {
    windows: rows.length,
    calls: new Set(rows.map((r) => r.call)).size,
    eligible,
    claims,
    correct,
    groundedPrecision: claims ? correct / claims : null,
    eligibleRecall: eligible ? correct / eligible : null,
    citationSupport: claims ? grounded / claims : null,
    unsupported,
    incorrectMisses,
    abstentions,
    critical,
    failed,
  };
}
export function evaluateCoaching(raw: unknown) {
  const { reference, revisions } = evaluationInput.parse(raw);
  unique(reference.map((row) => row.id));
  unique(revisions.map((row) => row.name));
  const agreement = reference.filter((r) => r.first === r.second).length / reference.length;
  const groups = new Set(reference.map((r) => r.group));
  return {
    agreement,
    revisions: revisions.map(({ name, predictions }) => {
      unique(predictions.map((p) => p.id));
      const index = new Map(predictions.map((p) => [p.id, p]));
      if (predictions.length !== reference.length || reference.some((r) => !index.has(r.id)))
        throw new Error("Score every window exactly once. Use unknown for an abstention.");
      const total = score(reference, index);
      const byBehavior = Object.fromEntries(
        behavior.options.map((key) => [
          key,
          score(
            reference.filter((r) => r.behavior === key),
            index,
          ),
        ]),
      );
      const byGroup = Object.fromEntries(
        [...groups].map((key) => [
          key,
          score(
            reference.filter((r) => r.group === key),
            index,
          ),
        ]),
      );
      return { name, total, byBehavior, byGroup };
    }),
  };
}
