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

// The report has one quote slot. For a model-labelled exchange, require
// every excerpt to be real, uniquely attributed, nearby and in order. Show
// one original excerpt without concatenating statements by different people.
function oneQuote(row: unknown, source: Evidence[], seller: boolean) {
  if (!row || typeof row !== "object" || !("evidence_quote" in row)) return row;
  const text = row.evidence_quote;
  if (typeof text !== "string" || !/^(?:Buyer|Rep):\s*[“"]/.test(text)) return row;
  if (text.length > 2400) return null;
  const part = /(Buyer|Rep):\s*(?:“([^”]+)”|"([^"]+)")\s*/gy;
  let offset = 0,
    first = -1,
    last = -1;
  let selected = "";
  for (let n = 0; offset < text.length && n < 5; n++) {
    const match = part.exec(text);
    if (!match) return null;
    offset = part.lastIndex;
    const quote = (match[2] ?? match[3]).trim();
    if (quote.replace(/\[[^\]]*\]/g, "").trim().length < 8) return null;
    const speaker = match[1] === "Rep" ? "rep" : "customer";
    const hits = source.filter(
      (t, i) => t.turn_id === i && t.speaker === speaker && t.text.includes(quote),
    );
    if (hits.length !== 1 || hits[0].turn_id <= last) return null;
    last = hits[0].turn_id;
    if (first < 0) first = last;
    if (last - first > 4) return null;
    if ((!seller || speaker === "rep") && quote.length > selected.length) selected = quote;
  }
  if (!selected || offset !== text.length) return null;
  return { ...row, evidence_quote: selected };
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
    const raw = result.coaching as Record<string, unknown>;
    const points = (rows: unknown) =>
      Array.isArray(rows) ? rows.map((row) => oneQuote(row, source, true)) : [];
    const coaching = normalizeCoaching(
      { strengths: points(raw.strengths), improvements: points(raw.improvements) },
      transcript,
    );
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
    const conduct = normalizeConduct(
      result.observable_conduct.map((row) => oneQuote(row, source, false)),
      transcript,
    );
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
