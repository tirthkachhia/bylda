import type { PALCallOptions } from "../pal/types.ts";
import { conductTool, normalizeConduct } from "../observable-conduct.ts";
import { coachingTool, normalizeCoaching } from "./analysis-prompt.ts";
import type { Evidence } from "./behavior-intelligence.ts";

// Some complete tool responses omit whole sections. Ask for those sections
// on the existing evidence pass without replacing intact extraction fields.
export function requestMissingSections(review: PALCallOptions, saved: Record<string, unknown>) {
  const missing = {
    ...(saved.coaching == null ? { coaching: coachingTool } : {}),
    ...(saved.observable_conduct == null ? { observable_conduct: conductTool } : {}),
  };
  if (!Object.keys(missing).length || !review.tool) return review;
  const params = review.tool.parameters;
  return {
    ...review,
    systemPrompt:
      review.systemPrompt +
      " After completing the independent reviews, supply just the missing reporting sections in the schema. Use only transcript turns. For coaching give one supported strength and improvement where possible with exact seller quotes. For observable conduct include only categories demonstrated by an exact quote. Omit unsupported items. No claims about intent, compliance or sales outcomes.",
    tool: {
      ...review.tool,
      parameters: {
        ...params,
        properties: { ...(params.properties as object), ...missing },
        required: [...(params.required as string[]), ...Object.keys(missing)],
      },
    },
  };
}

export function recoverSections(
  saved: Record<string, unknown>,
  result: Record<string, unknown> | undefined,
  source: Evidence[],
) {
  if (!result || (saved.coaching != null && saved.observable_conduct != null)) return saved;
  const turns = source.map((t) => t.text.replace(/\s+/g, " ").trim());
  const recovered = { ...saved };
  const transcript = turns.join("\n");
  if (saved.coaching == null && result.coaching) {
    const coaching = normalizeCoaching(result.coaching, transcript);
    const cited = (point: { evidence_quote: string }) =>
      turns.some(
        (text, i) =>
          source[i].speaker === "rep" &&
          text.includes(point.evidence_quote.replace(/\s+/g, " ").trim()),
      );
    const strengths = coaching.strengths.filter(cited);
    const improvements = coaching.improvements.filter(cited);
    if (strengths.length || improvements.length)
      recovered.coaching = {
        strengths,
        improvements,
        next_call_focus: improvements[0]?.point ?? "",
      };
  }
  if (saved.observable_conduct == null && Array.isArray(result.observable_conduct)) {
    const conduct = normalizeConduct(result.observable_conduct, transcript);
    recovered.observable_conduct = conduct.observations.filter((item) =>
      turns.some(
        (text, i) =>
          source[i].speaker !== "unknown" &&
          text.includes(item.evidence_quote.replace(/\s+/g, " ").trim()),
      ),
    );
  }
  return recovered;
}
