import type { BehaviorAnalysis, Evidence } from "./behavior-intelligence.ts";

export const evidenceReviewTool = {
  name: "review_behavior_evidence",
  description:
    "Independently check each proposed claim against the transcript, including contradictory turns.",
  parameters: {
    type: "object",
    properties: {
      reviews: {
        type: "array",
        items: {
          type: "object",
          properties: {
            claim_id: { type: "string" },
            verdict: { type: "string", enum: ["supported", "contradicted", "insufficient"] },
            quotes: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  turn_id: { type: "integer" },
                  quote: { type: "string" },
                },
                required: ["turn_id", "quote"],
              },
            },
          },
          required: ["claim_id", "verdict", "quotes"],
        },
      },
    },
    required: ["reviews"],
  },
};

export function behaviorClaims(analysis: BehaviorAnalysis) {
  return [
    ...analysis.events.map((event) => ({ claim_id: event.occurrence_key, claim: event })),
    ...Object.entries(analysis.dimensions)
      .filter(([, finding]) => finding.assessment !== "unknown")
      .map(([dimension, finding]) => ({ claim_id: `dimension:${dimension}`, claim: finding })),
    ...(analysis.final_state.verification !== "unknown"
      ? [{ claim_id: "final_state", claim: analysis.final_state }]
      : []),
  ];
}

/** Missing, duplicate or invented review evidence never passes the gate. */
export function applyEvidenceReview(analysis: BehaviorAnalysis, raw: unknown, source: Evidence[]) {
  const reviews = (raw as { reviews?: unknown } | null)?.reviews;
  if (!Array.isArray(reviews)) throw new Error("Evidence review returned an incomplete result.");
  const byId = new Map(source.map((t) => [t.turn_id, t]));
  const supported = (id: string, evidence: Evidence[], required: Evidence[][]) => {
    const matches = reviews.filter((row) => row?.claim_id === id);
    if (matches.length !== 1) return false;
    const review = matches[0];
    if (review.verdict !== "supported" || !Array.isArray(review.quotes) || !review.quotes.length)
      return false;
    const verified = new Set<number>();
    for (const quote of review.quotes) {
      const turn = byId.get(quote?.turn_id);
      if (
        !turn ||
        typeof quote.quote !== "string" ||
        !turn.text.includes(quote.quote) ||
        !evidence.some(
          (t) => t.turn_id === turn.turn_id && t.speaker === turn.speaker && t.text === turn.text,
        )
      )
        return false;
      // Short replies can be meaningful in full. A fragment such as
      // "yes" inside a longer, conditional reply cannot verify it.
      const excerpt = quote.quote.trim();
      if (
        !excerpt ||
        excerpt.length < Math.min(8, turn.text.trim().length) ||
        !/[\p{L}\p{N}]/u.test(excerpt)
      )
        return false;
      verified.add(turn.turn_id);
    }
    return required.every((group) => group.some((t) => verified.has(t.turn_id)));
  };
  const accepted = analysis.events.filter((event) => {
    const { rep_evidence: rep, buyer_evidence: buyer, context_evidence: context } = event;
    return supported(
      event.occurrence_key,
      [...context, ...rep, ...buyer],
      buyer.length ? [rep, buyer] : [rep],
    );
  });
  analysis.rejected += analysis.events.length - accepted.length;
  analysis.events = accepted;
  for (const [dimension, finding] of Object.entries(analysis.dimensions)) {
    const rep = finding.evidence.filter((t) => t.speaker === "rep");
    const buyer = finding.evidence.filter((t) => t.speaker === "customer");
    const required =
      dimension === "buyer_state"
        ? [buyer]
        : dimension === "sales_effectiveness"
          ? [rep, buyer]
          : dimension === "rep_behavior" || dimension === "risk_review"
            ? [rep]
            : [finding.evidence];
    if (
      finding.assessment !== "unknown" &&
      !supported("dimension:" + dimension, finding.evidence, required)
    ) {
      delete finding.policy_reference;
      finding.assessment = "unknown";
      finding.explanation = "The evidence review did not establish this claim.";
    }
  }
  if (!supported("final_state", analysis.final_state.evidence, [analysis.final_state.evidence]))
    analysis.final_state = { label: "Unknown", evidence: [], verification: "unknown" };
  return analysis;
}
