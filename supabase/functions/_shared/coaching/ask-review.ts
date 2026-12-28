import { normalizeAskAnswer, reviewedAnswer } from "./ask-evidence.ts";
import { evidenceReviewTool } from "./evidence-review.ts";

// Keep the shared behavior reviewer unchanged. Only Ask needs to know whether
// a statement can answer the user's question without other draft paragraphs.
const { reviews } = evidenceReviewTool.parameters.properties;
export const askReviewTool = {
  ...evidenceReviewTool,
  parameters: {
    ...evidenceReviewTool.parameters,
    properties: {
      reviews: {
        ...reviews,
        items: {
          ...reviews.items,
          properties: { ...reviews.items.properties, standalone_example: { type: "boolean" } },
          required: [...reviews.items.required, "standalone_example"],
        },
      },
    },
  },
};

type Answer = NonNullable<ReturnType<typeof normalizeAskAnswer>>;
export function verifiedExamples(draft: Answer, raw: unknown, question: string, advice: boolean) {
  if (reviewedAnswer(draft, raw)) return draft;
  // One side of a comparison, a conditional agreement without its conditions,
  // or a script without its buyer cue can materially change the answer.
  if (
    advice ||
    draft.claims.length < 2 ||
    /\b(?:who|why|compar\w*|rank\w*|best|worst|better|worse|most|least|versus|vs|rate|percent\w*|total|trend\w*|frequency|always|never|every|all|how (?:many|often|much)|next steps?|follow[ -]?up|agre\w*|commit\w*|promis\w*|book\w*|schedul\w*|clos\w*|permission|consent|outcome\w*)\b/i.test(
      question,
    )
  )
    return null;
  const rows = (raw as { reviews?: unknown } | null)?.reviews;
  if (!Array.isArray(rows) || rows.length !== draft.claims.length) return null;
  const segments = [];
  for (const claim of draft.claims) {
    const matches = rows.filter((r) => r?.claim_id === claim.claim_id);
    if (matches.length !== 1) return null;
    const [row] = matches;
    if (typeof row.standalone_example !== "boolean" || !Array.isArray(row.quotes)) return null;
    if (row.verdict === "insufficient" && !row.standalone_example) continue;
    // A contradiction or malformed support invalidates the draft as a whole.
    if (!reviewedAnswer({ ...draft, claims: [claim] }, { reviews: [row] })) return null;
    if (
      !row.standalone_example ||
      /^(?:try:|he |she |it |they |this |that |then |instead |however |but |so |also )/i.test(
        claim.text,
      ) ||
      /\b(?:agreed|promised|committed|confirmed|scheduled|booked|closed|won|lost|consented|should|must|always|never|usually|most|every)\b/i.test(
        claim.text,
      )
    )
      continue;
    const calls = new Set(
      draft.citations.filter((c) => claim.source_ids.includes(c.id)).map((c) => c.call_id),
    );
    if (calls.size === 1) segments.push(claim);
  }
  const verified = normalizeAskAnswer({ segments }, draft.citations);
  if (!verified) return null;
  return { ...verified, answer: verified.answer + "\n\nOnly these examples could be verified." };
}

// Reporting a suggestion or a change is different from requesting one.
// Test each clause so "What did she suggest? Give me a better reply." can do both.
export function requestsAdvice(text: string) {
  return text
    .replace(/“[^”]*”|"[^"]*"/g, " ")
    .split(
      /[?!.;]|\band (?=(?:what|how|could|can|would|should|give|suggest|write|draft|coach|rewrite)\b)/i,
    )
    .some((part) => {
      const q = part.trim();
      if (
        /\b(?:(?:draft|write|compose|rewrite|give me) (?:me )?(?:a |an |the )?(?:better |new |follow[ -]?up )?(?:email|response|reply|text|script|opener)|how (?:could|would|can|should) (?:i|we|you) (?:respond|reply|react)|what (?:can|could|would|should) (?:i|we|you) say|(?:could|can|would) you (?:suggest|recommend|coach|improve|rewrite)|what (?:do|would) you (?:suggest|recommend)|(?:he|she|they|i|rep|seller) (?:could|should) (?:have )?(?:said|say|do|try|ask|change|improve))\b/i.test(
          q,
        )
      )
        return true;
      if (
        /\b(?:did|was|were|has|had|said|mentioned|asked|suggested|recommended|changed|tried|improved)\b/i.test(
          q,
        ) &&
        !/\b(?:should|could have|would you|give me|rewrite|rephrase)\b/i.test(q)
      )
        return false;
      return /\b(?:instead|try|improve\w*|practice|coach\w*|feedback|suggest\w*|should|differently|better|advice|recommend\w*|rewrite|script|rephrase|change)\b/i.test(
        q,
      );
    });
}

export function factualDraft(raw: unknown) {
  const segments = (raw as { segments?: unknown } | null)?.segments;
  if (!Array.isArray(segments)) return raw;
  return {
    segments: segments.filter(
      (s) =>
        typeof s?.text !== "string" ||
        !/^\s*(?:try|suggested (?:script|line|response)|sample (?:script|response))\s*:/i.test(
          s.text,
        ),
    ),
  };
}
