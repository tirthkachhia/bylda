import { restrictsGuidance } from "./library-guidance.ts";
import { isBuyerRefusal } from "./refusal.ts";

// For optional lesson selection only. Withholding a hint never sets CRM
// consent, marks a call lost, changes a grade or blocks an actual delivery.
export function normalizeCue(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, "")
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const contact =
  /\b(?:no (?:more|further|additional) (?:contact|calls?|messages?|emails?|texts?|follow ?ups?)|(?:take|keep|leave|remove) (?:me|us|(?:our|this|my) (?:office|account|team|number|name|address)) (?:off|from)|(?:remove|delete|erase) (?:our|my) (?:details|information|data|address|number|contact)|(?:i(?: am|'m)? )?opt(?:ing)? out|leave (?:me|us) alone|stay off (?:the|this|our|my) (?:line|phone)|decline (?:any )?(?:further )?(?:contact|communication|messages?|calls?))\b/i;
const permission =
  /\b(?:(?:don't|do not|never|no need to) (?:phone|reach|follow ?up|send|approach|visit|have (?:our |my )?(?:consent|permission|authorization))|(?:never|haven't|didn't|did not|do not|don't) (?:authori[sz]\w*|agree\w*|consent\w*)|refrain from (?:contact\w*|call\w*|messag\w*|email\w*|text\w*)|(?:emails?|phone|calls?|texts?|messages?|text messages?|the portal) (?:is |are )?(?:the )?only|(?:by|via) (?:email|text|phone|the portal) (?:and )?nothing (?:else|more))\b/i;
const buyerOwned =
  /\b(?:i|we)(?:'ll| will| shall| am going to| are going to) (?:get (?:back to you|in touch)|follow ?up|reach out|call you|email you|contact you|write back|let you know|message you|text you|phone you)\b/i;
const pause =
  /\b(?:give (?:me|us) (?:some )?space|(?:leave|end|stop) (?:it|this|things) (?:here|there)|(?:put|keep) (?:it|this|that|things) on (?:hold|pause|ice)|nothing (?:else|more)|(?:isn't|not) a good time|(?:let's|going to|want to|need to) (?:shelve|pause|defer|table) (?:this|it|that)|cancel (?:the|my|our|this|that) (?:call|meeting|appointment|visit|invite))\b/i;
const closed =
  /\b(?:decided (?:against|to pass|not to)|(?:not|won't|will not) (?:be )?(?:proceed\w*|mov\w* forward|go\w* ahead)|(?:going to|will|we'll|i'll) pass (?:on )?(?:this|it|that)(?=[.!?,]|$)|(?:it's|that is|that's|this is) a no (?:for|from) (?:us|me)|(?:concludes?|ends?) (?:this|our|the) (?:discussion|conversation|call)|(?:close|closing) (?:this|it|that) out)\b/i;

export function blocksLesson(text: string) {
  const words = normalizeCue(text)
    .replace(/[‐‑–—-]+/g, " ")
    .replace(/\b(don|won|didn|haven|isn)t\b/gi, "$1't")
    .replace(
      /\bill (?:get in touch|contact you|follow up|reach out|call you)\b/gi,
      "I will follow up",
    );
  // Preserve the opt-out checks on the entire utterance. Only the broader
  // optional pause detector needs disambiguation for operational descriptions.
  const pauseContext = words
    .replace(/\b(?:i|we) (?:don't|do not) call (?:our |my )?payroll in\b/gi, " ")
    .replace(
      /\bstop (?:losing|dropping|missing|duplicating) (?:orders|tickets|deadlines|records|invoices)\b/gi,
      " ",
    );
  return (
    isBuyerRefusal(text) ||
    isBuyerRefusal(words) ||
    restrictsGuidance(pauseContext) ||
    [contact, permission, buyerOwned, pause, closed].some((pattern) => pattern.test(words))
  );
}
