import type { PALCallOptions } from "../pal/types.ts";
import { evidenceReviewTool } from "./evidence-review.ts";
import type { Evidence } from "./behavior-intelligence.ts";

// Only the native review has this exact schema. Keep one unabridged copy
// of each turn. Claims retain their original role-specific evidence lists.
export function compactNativeReview(options: PALCallOptions): PALCallOptions {
  if (options.tool !== evidenceReviewTool || !options.userPrompt) return options;
  const { source_turns, claims } = JSON.parse(options.userPrompt) as {
    source_turns: Evidence[];
    claims: unknown[];
  };
  if (!Array.isArray(source_turns) || !Array.isArray(claims)) return options;
  const source = new Map(source_turns.map((t) => [t.turn_id, t]));
  if (source.size !== source_turns.length) throw new Error("Ambiguous transcript");
  const input = JSON.stringify(
    {
      turns: source_turns.map((t) => [t.turn_id, t.speaker, t.text]),
      claims,
    },
    (key, value) => {
      if (
        !["evidence", "buyer_evidence", "rep_evidence", "context_evidence"].includes(key) ||
        !Array.isArray(value)
      )
        return value;
      return value.map((t) => {
        const actual = source.get(t.turn_id);
        if (!actual || t.text !== actual.text || t.speaker !== actual.speaker)
          throw new Error("Inconsistent claim source");
        return t.turn_id;
      });
    },
  );
  return {
    ...options,
    systemPrompt:
      options.systemPrompt +
      " Turns are [ID,speaker,exact text]. Evidence lists contain IDs. Use the shortest unambiguous verbatim supporting excerpts including conditions and negations. For unsupported claims return empty quotes.",
    userPrompt: input,
  };
}
