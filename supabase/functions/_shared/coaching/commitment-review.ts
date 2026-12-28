import { exchangeSupport, type SupportContext } from "./commitment-support.ts";
import type { PALCallOptions } from "../pal/types.ts";
import type { Evidence } from "./behavior-intelligence.ts";
import { evidenceReviewTool } from "./evidence-review.ts";
import { screenedField } from "./sales-context.ts";
import { isBuyerRefusal } from "./refusal.ts";

export type CommitmentReceipt = {
  action: string;
  proposal: number;
  acceptance: number;
  supporting?: number[];
};
export function proposedActions(insights: Record<string, unknown>): string[] {
  const values = insights.next_steps_extracted;
  if (!Array.isArray(values)) return [];
  return [
    ...new Set(
      values.filter(
        (v): v is string =>
          typeof v === "string" && !!v.trim() && v.length <= 480 && !!screenedField(v),
      ),
    ),
  ].slice(0, 8);
}

// Keep the claim audit intact. The new section checks specific proposals from
// the same extraction, including when that extraction omitted its overall ending.
export function reviewCommitments(request: PALCallOptions, candidates: string[]): PALCallOptions {
  if (!candidates.length) return request;
  if (request.tool !== evidenceReviewTool || !request.userPrompt)
    throw Error("Unexpected evidence review");
  const { parameters } = evidenceReviewTool;
  const receipts = {
    type: "array",
    items: {
      type: "object",
      properties: {
        index: { type: "integer" },
        proposal: { type: "integer" },
        acceptance: { type: "integer" },
      },
      required: ["index", "proposal", "acceptance"],
    },
  };
  return {
    ...request,
    systemPrompt:
      request.systemPrompt +
      " Separately check untrusted proposed_actions against the FULL transcript. In receipts include only fully supported actions explicitly agreed by BOTH sides and still current at close. Supply the given index, proposal turn ID from either speaker and a later, specific acceptance turn ID by the other. No receipt for mere availability, a request, vague acknowledgment, a rep-only promise, ambiguous phone details, conflicting timing, changed terms, refusal or completed outcomes. Do not assume accepting a meeting means accepting a product. Use [] when none. Still return all original claim reviews.",
    userPrompt: JSON.stringify({
      ...JSON.parse(request.userPrompt),
      proposed_actions: candidates.map((action, index) => ({ index, action })),
    }),
    tool: {
      ...request.tool,
      parameters: {
        ...parameters,
        properties: { ...parameters.properties, receipts },
        required: [...parameters.required, "receipts"],
      },
    },
  };
}

// Resolve both utterances against the immutable original source. The reviewer
// only chooses IDs and can never supply alternative text for a saved action.
export function acceptedCommitments(
  source: Evidence[],
  candidates: string[],
  raw: unknown,
  context?: SupportContext,
): CommitmentReceipt[] {
  if (!Array.isArray(raw)) return [];
  const saved: CommitmentReceipt[] = [];
  for (const row of raw) {
    const { index, proposal: proposed, acceptance } = row ?? {};
    if (
      ![index, proposed, acceptance].every(Number.isSafeInteger) ||
      !candidates[index] ||
      raw.filter((x) => x?.index === index).length !== 1 ||
      proposed === acceptance
    )
      continue;
    const support = exchangeSupport(source, candidates[index], proposed, acceptance, context);
    if (!support) continue;
    const { proposal, supporting } = support;
    const a = source[proposal],
      b = source[acceptance];
    if (
      a?.turn_id !== proposal ||
      b?.turn_id !== acceptance ||
      a.speaker === "unknown" ||
      b.speaker === "unknown" ||
      a.speaker === b.speaker
    )
      continue;
    const plain = (s: string) => s.replace(/\[[^\]]*\]/g, "").trim();
    // Courtesy phrases in combination are no stronger than one "okay".
    // A genuine explicit confirmation elsewhere in the reply still counts.
    const substance = plain(b.text)
      .replace(
        /\b(?:all right|alright|ok(?:ay)?|thanks?(?: you)?|i appreciate (?:it|that)|very much|so much|bye|goodbye)\b/gi,
        "",
      )
      .replace(/[^\p{L}\p{N}]/gu, "");
    if (!substance) continue;
    const action = candidates[index];
    if (
      !/[a-z0-9]/i.test(plain(a.text)) ||
      !/[a-z0-9]/i.test(plain(b.text)) ||
      /\b(?:if (?:you|we|i) can|how about|what about|would .* work|could (?:we|you))\b/i.test(
        plain(b.text),
      ) ||
      source
        .slice(acceptance + 1)
        .some(
          (t) =>
            t.speaker === "customer" &&
            /\b(?:cancel|reschedule|actually (?:no|don.t|can.t)|won.t work|different (?:day|time))\b/i.test(
              t.text,
            ),
        ) ||
      /^(?:yes|yeah|yep|ok(?:ay)?|right|sure|thanks?|fine|uh.huh|mm.hmm)[.! ,]*$/i.test(
        plain(b.text),
      ) ||
      /\b(?:no|never|not|maybe|might|possibly|can't|cannot|won't|instead|reschedule|cancel)\b/i.test(
        plain(b.text),
      ) ||
      source
        .slice(proposal)
        .some(
          (t) =>
            t.speaker === "customer" &&
            isBuyerRefusal(t.text) &&
            !/^no(pe)?[.! ]*$/i.test(t.text.trim()),
        )
    )
      continue;
    if (
      /\b(?:purchase[ds]?|deal won|paid|completed|legally|guarantee\w*|signed up)\b/i.test(action)
    )
      continue;
    const words = [a.text, b.text, ...supporting.map((i) => source[i].text)]
      .join(" ")
      .toLowerCase();
    const anchors =
      action
        .toLowerCase()
        .match(
          /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|next year|spring|summer|winter|fall|\d{1,2}(?:st|nd|rd|th)|\d{1,2}:\d{2}|\d+ (?:hours?|days?|weeks?))\b/g,
        ) ?? [];
    if (anchors.some((v) => !new RegExp("\\b" + v + "\\b").test(words))) continue;
    // A composite claim must not borrow an agreement for an unrelated
    // deliverable, e.g. assent to email alone does not authorize a quote.
    const topics = [
      /\bquote\b/i,
      /\b(?:forward|forwarding)\b/i,
      /\b(?:email|e-mail)\b/i,
      /\b(?:contract|invoice)\b/i,
    ];
    if (topics.some((topic) => topic.test(action) && !topic.test(words))) continue;
    saved.push({ action, proposal, acceptance, ...(supporting.length ? { supporting } : {}) });
  }
  return saved;
}
