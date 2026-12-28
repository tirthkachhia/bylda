import type { Evidence } from "./behavior-intelligence.ts";
import { screenedField } from "./sales-context.ts";

// Navigation only. Never append inferred commitments or buyer facts to the
// evidence. Preserve the request and the actual respondent as distinct turns.
export function decisionSignals(source: Evidence[], visible: ReadonlySet<number>) {
  const asks: Array<[number, number | null]> = [];
  const owner: number[] = [],
    options: number[] = [];
  const useful = (t?: Evidence) =>
    t &&
    visible.has(t.turn_id) &&
    t.speaker !== "unknown" &&
    screenedField(t.text) &&
    !/^\[(?:omitted|contact exchange)\]$/i.test(t.text.trim());
  for (const turn of source) {
    if (!useful(turn)) continue;
    const id = turn.turn_id;
    const text = turn.text.replaceAll("’", "'");
    if (turn.speaker === "customer") {
      // Topic requests outrank identity, routing and calendar questions.
      if (
        !/\?/.test(text) ||
        !/\b(?:do you (?:guys )?(?:offer|provide|support|handle|cover|work with|integrate|sync\w*|charge)|how (?:does|do|much|would|can)|what (?:would|does|is|are|services?|else)|can (?:i|we|it|you)|is (?:it|that) (?:possible|required)|will (?:it|that|you)|does (?:it|that)|price|cost|charg\w*|fee|quote|compatible|sync\w*|integrat\w*|appl(?:y|ies)|qualify)\b/i.test(
          text,
        ) ||
        /\b(?:who is|name|calling from|email address|what time|call (?:back|you)|place you on hold)\b/i.test(
          text.replaceAll("[name]", ""),
        )
      )
        continue;
      let reply: number | null = null;
      for (const next of source.slice(id + 1, id + 4)) {
        if (!useful(next)) break;
        if (next.speaker === "rep") {
          reply = next.turn_id;
          break;
        }
      }
      asks.push([id, reply]);
    } else if (
      /\b(?:call|email|send|schedule|invite|calendar|link|meeting|offer|quote|confirm|remind|meet|visit|follow up)\b/i.test(
        text,
      )
    ) {
      if (/\b(?:i|we)(?:'ll| (?:will|am going to|are going to))\b/i.test(text)) owner.push(id);
      if (/\b(?:or|either|alternatively|otherwise|instead|rather than)\b/i.test(text))
        options.push(id);
    }
  }
  return {
    ...(asks.length ? { buyerQuestions: asks.slice(-6) } : {}),
    ...(owner.length ? { sellerPlans: owner.slice(-4) } : {}),
    ...(options.length ? { alternatives: options.slice(-4) } : {}),
  };
}
