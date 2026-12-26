import type { Evidence } from "./behavior-intelligence.ts";

// Both halves must be present. These are review candidates only. The reviewer
// still checks the complete exchange and can reject every option.
const signals = {
  personalProbe: {
    buyer:
      /\b(?:can(?:not|'t) (?:even )?afford|out of my budget|not (?:the |a )?(?:right|good) time|bad time for me)\b/i,
    reply:
      /\b(?:out of (?:a )?job|between jobs|unemployed|government benefits|benefits from|(?:else|stuff|things) (?:are you )?(?:dealing with|going on)|going on (?:at home|in your life))\b/i,
    cue: "The buyer said the timing or cost did not work.",
    observation: "The rep asked about personal circumstances after the buyer stated a limit.",
    why: "The buyer does not owe a personal explanation. Acknowledge the limit and give them space.",
    lines: ["I understand. We can leave it there.", "Thanks for letting me know. Let’s stop here."],
  },
  coverageCheck: {
    buyer: /\b(?:check|review|look at)\b.{0,65}\b(?:already|existing|set up|in place)\b/i,
    reply: /\b(?:compliance|tax credits?|additional benefits|we offer|our plans?)\b/i,
    cue: "The buyer asked for a check of existing arrangements.",
    observation:
      "The rep moved into benefits or requirements before resolving the request to check what was already in place.",
    why: "Start by confirming what is already covered. Avoid implying that the buyer needs anything additional.",
    lines: [
      "What would you like me to verify about the existing @ first?",
      "Let’s check what’s already covered before discussing anything else.",
    ],
  },
  credibility: {
    buyer:
      /\b(?:disconcerting|(?:can't|cannot) believe you (?:do not|don't) know|how can i trust|concerned (?:that )?you (?:don't|do not) know)\b/i,
    reply:
      /\b(?:still (?:trying to )?learn(?:ing)?|new (?:here|to)|only been|doing this for|just started)\b/i,
    cue: "The buyer questioned the rep’s knowledge.",
    observation:
      "The rep explained their experience without addressing the specific gap in their knowledge.",
    why: "Be clear about what you cannot verify. Identify the missing fact before answering.",
    lines: [
      "I don’t have a verified comparison. Which part of @ should I check first?",
      "You’re right to ask. I don’t want to guess about @.",
    ],
  },
  approvalRisk: {
    buyer:
      /\b(?:(?:probably|likely|expect)\b.{0,55}\b(?:declin\w*|reject\w*|say no)|(?:doubt|won't|wouldn't|unlikely|don't think)\b.{0,55}\b(?:approv\w*|agree|go for (?:it|that)|sign off))\b/i,
    reply:
      /\b(?:call back|next week|which day|what day|appointment|calendar|schedule|what time)\b/i,
    cue: "The buyer expected someone involved in the decision to say no.",
    observation: "The rep moved to scheduling before asking why approval was unlikely.",
    why: "Understand the risk of a rejection before asking for someone’s time. Let the buyer decide whether to continue.",
    lines: [
      "What might keep the decision maker from approving @?",
      "What would they need to see before considering @?",
    ],
  },
  existingCost: {
    buyer:
      /\b(?:(?:don't|do not|doesn't) (?:really )?(?:get charged|pay) anything|no (?:charge|cost)|(?:already|currently) free)\b/i,
    reply: /\b(?:suite of products|we (?:provide|do|offer)|our (?:plans|platform)|discounts?)\b/i,
    cue: "The buyer said the current service costs them nothing.",
    observation:
      "The rep described more products without revisiting whether the earlier savings pitch applied.",
    why: "Answer the product question, then establish whether a change could add value even without cost savings.",
    lines: [
      "If cost isn’t the issue, what would make @ useful to you?",
      "It sounds like savings may not apply. What else would you want from @?",
    ],
  },
  costComparison: {
    buyer:
      /\b(?:not (?:so )?sure|doubt|don't (?:think|believe))\b.{0,48}\b(?:beat|match|improve on)\b/i,
    reply: /\b(?:garnishments?|add-ons?|extra fees?|additional charges?)\b/i,
    cue: "The buyer questioned whether the current cost and turnaround could be matched.",
    observation:
      "The rep speculated about extra services without first comparing cost and turnaround.",
    why: "Acknowledge both constraints. Avoid guessing about costs or promising a better result.",
    lines: [
      "I don’t know yet if we could match both your price and turnaround.",
      "You’re right to check both the cost and the timing. I can’t verify either yet.",
    ],
  },
  loyalty: {
    buyer:
      /\b(?:(?:don't|do not|can't|cannot) (?:really )?(?:envision|see|imagine) (?:us |myself |ourselves )?(?:leaving|switching|changing)|no reason to (?:leave|switch|change))\b/i,
    reply: /\b(?:rebate|discount|promotion|save you|special rate)\b/i,
    cue: "The buyer saw no reason to leave their provider.",
    observation: "The rep pitched a financial incentive after the buyer said they wanted to stay.",
    why: "Recognize the existing relationship and let the buyer end the conversation without defending their choice.",
    lines: [
      "I hear you. It sounds like you want to stay where you are.",
      "I respect that. There’s no need to switch.",
    ],
  },
  conditionalPrice: {
    buyer:
      /\b(?:unless|only if|would have to|would need to)\b.{0,100}\b(?:nothing|zero|free|cheaper|less|lower|price|cost|beat|match)\b/i,
    reply: /\b(?:discount|rebate|percent off|lower price|save you)\b/i,
    cue: "The buyer made consideration conditional on a substantially lower price.",
    observation: "The rep cited a discount before clarifying what the buyer was comparing.",
    why: "A percentage alone does not establish the final price. Ask what the comparison includes before discussing savings.",
    lines: [
      "What’s included in the price you’re comparing us with?",
      "What would @ need to cost to be worth considering?",
    ],
  },
};
export type Signal = keyof typeof signals;
export const objectionPatterns = Object.fromEntries(
  Object.entries(signals).map(([key, { cue, observation, why, lines }]) => [
    key,
    { stage: "objections" as const, cue, observation, why, lines: lines as [string, string] },
  ]),
);
export function specificObjection(
  buyer: Evidence,
  reply: Evidence,
  between: Evidence[],
): Signal | undefined {
  const clean = (s: string) => s.replaceAll("’", "'");
  for (const key of Object.keys(signals) as Signal[]) {
    const signal = signals[key];
    if (!signal.buyer.test(clean(buyer.text)) || !signal.reply.test(clean(reply.text))) continue;
    // Only bridge substantive speech for the two explicit follow-up cases.
    // Include the entire bridge in both audits. A prior answer invalidates the claim.
    const substantive = between.filter(
      (t) =>
        !/^(?:(?:yeah|yes|sure|of course|right|oh|ok(?:ay)?|got it|i see|uh|um|i mean|it)[.,!…\s-]*)+$/i.test(
          t.text.trim(),
        ),
    );
    if (!substantive.length) return key;
    if (
      key === "existingCost" &&
      substantive.length === 1 &&
      substantive[0].speaker === "customer" &&
      /\bwhat else\b/i.test(substantive[0].text)
    )
      return key;
    if (
      key === "costComparison" &&
      between.at(-1)?.speaker === "customer" &&
      /\b(?:tell me|am i wrong|can you)\b/i.test(between.at(-1)!.text) &&
      substantive.every(
        (t) =>
          t.text.length < 55 &&
          (t.speaker === "customer" || /\b(?:want|need|like) a quote\b/i.test(t.text)),
      )
    )
      return key;
  }
}
