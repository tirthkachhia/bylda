import type { Evidence } from "./behavior-intelligence.ts";
import { screenedField } from "./sales-context.ts";

// An assertion about one object cannot borrow a different object's status,
// channel or date. A later correction can veto support, never add support.
const normal = (s: string) => s.toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ").trim();
const units = (s: string) =>
  normal(s)
    .split(/(?<=[.!?;])\s+|,?\s+(?:but|however|whereas)\s+/)
    .filter(Boolean);
const uncertain =
  /\b(?:if|might|perhaps|maybe|conditional on|pending|unless|unconfirmed|not|never|yet|may|could|possibly|subject to|awaiting|depends? on|don't|can't|cannot|unsure|i think|i believe|needs? to|must approve|would need|would like|requested|notified of a possible)\b|\?/;
const verified =
  /\b(?:checked|verified|signed agreement|written confirmation|signed release|confirmed in writing|documented)\b/;
const approval = /\b(?:approved|approval|signed off|authorized)\b/;
const quote = /\b(?:quote|estimate|proposal)\b/;
const affirmative = /\b(?:will|i'll|we'll|committed to|promised (?:to|that)|agreed to|going to)\b/;
const timing =
  /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|today|tonight|next week|this week|morning|afternoon|evening|noon|midnight|\d{1,2}(?::\d\d)?(?:\s*[ap]\.?m\.?)?)\b/g;
const channels = [
  /\be-?mail(?:ed|ing)?\b/,
  /\b(?:text|sms)\b/,
  /\bportal\b/,
  /\b(?:telephone|phone|call)\b/,
];
const eligibility =
  /\b(?:part[ -]time|full[ -]time|minimum (?:weekly )?hours|hours (?:do|are|per|worked))\b/;
const scope =
  /\b(?:applies to|required to|must (?:file|enroll|submit|register|provide)|obligated to|is mandatory|are exempt|is exempt|is covered|are covered)\b/;
const finalStatus =
  /\b(?:is|are|you're|we're|now|already|was|were) (?:fully )?(?:compliant|in compliance|accepted by the program)\b/;
const deadline = /\b(?:deadline|filing date|due (?:by|on)|must file by)\b/;
const conditionalQuestion =
  /\b(?:whether|determine if|check if|verify if|know if|uncertain|cannot confirm|can't confirm|not sure|may not|might not)\b/;
const approvalSubjects =
  /\b(?:equipment|travel|order|purchase|loan|budget|contract|proposal|estimate|quote|spouse|child)\b/g;
const objects =
  /\b(?:order|equipment|travel|loan|application|coverage|policy|purchase|contract|plan|notice|budget|release|proposal|estimate|quote)\b/g;
const people =
  /\b(?:manager|director|board|owner|committee|partner|finance|insurer|underwriter|specialist)\b/g;
function matches(pattern: RegExp, proposed: string, evidence: string) {
  const values = new Set<string>(evidence.match(pattern) ?? []);
  return (proposed.match(pattern) ?? []).every((k) => values.has(k));
}
function supports(
  text: string,
  anchors: number[],
  source: Evidence[],
  claim: RegExp,
  role?: Evidence["speaker"],
  extra?: (part: string, t: Evidence) => boolean,
) {
  return anchors.some((id) => {
    const t = source[id];
    if (!t || t.speaker === "unknown" || (role && t.speaker !== role) || !screenedField(t.text))
      return false;
    if (
      source
        .slice(id + 1)
        .some(
          (later) =>
            later.speaker !== "unknown" &&
            /\b(?:correction|instead|retract\w*|cancel\w*|no longer|not approved|mistaken|reschedul\w*)\b/i.test(
              later.text,
            ) &&
            (claim.test(normal(later.text)) ||
              /\b(?:correction|retract\w*|reschedul\w*)\b/i.test(later.text)),
        )
    )
      return false;
    return units(t.text).some((part) => {
      if (!claim.test(part) || uncertain.test(part)) return false;
      if (
        claim === approval &&
        /\b(?:pre-approval|conditional approval|initial approval|awaiting approval|need approval|approval required|approval process|request for approval)\b/.test(
          part,
        )
      )
        return false;
      if (!matches(people, text, part)) return false;
      if (role && claim === approval) {
        // A report is evidence of what that speaker said. Independently
        // cited amounts and actions still go through the number checks.
        if (!matches(approvalSubjects, text, part)) return false;
      } else if (!matches(objects, text, part) || !matches(timing, text, part)) return false;
      return !extra || extra(part, t);
    });
  });
}
function roleOf(text: string) {
  if (/^(?:the )?(?:seller|rep|representative|agent|specialist)\b/.test(text))
    return "rep" as const;
  if (/^(?:the )?(?:buyer|prospect|customer|caller)\b/.test(text)) return "customer" as const;
}
function assertedScope(text: string, anchors: number[], source: Evidence[]) {
  if (
    conditionalQuestion.test(text) ||
    (/^(?:which|what|who|are|is|does|do)\b.*\?$/.test(text) && !deadline.test(text))
  )
    return true;
  for (const test of [scope, finalStatus, deadline]) {
    if (!test.test(text)) continue;
    if (
      test === deadline &&
      /\b(?:what|which|when|is there|verify if)\b/.test(text) &&
      !text.match(timing)
    )
      continue;
    if (!supports(text, anchors, source, test, undefined, (_, t) => verified.test(normal(t.text))))
      return false;
  }
  return true;
}
function supportedUnit(text: string, anchors: number[], source: Evidence[]) {
  if (!assertedScope(text, anchors, source)) return false;
  if (/\b(?:accepted|approved) (?:the |a )?(?:written )?(?:quote|estimate|proposal)\b/.test(text)) {
    const actor = roleOf(text);
    return (
      !!actor &&
      supports(text, anchors, source, quote, actor, (part) =>
        /\b(?:i|we) (?:accept(?:ed)?|approv(?:e|ed))\b/.test(part),
      )
    );
  }
  if (
    approval.test(text) &&
    !uncertain.test(text) &&
    !/\b(?:pre-approval|conditional approval|initial approval|no approval|without approval|approval is required|waiting for approval)\b/.test(
      text,
    )
  ) {
    const reporting = /\b(?:said|report(?:ed|s)?|stated|told)\b/.test(text);
    const role = reporting
      ? (roleOf(text.split(", and ").at(-1) ?? text) ?? roleOf(text))
      : undefined;
    if (
      !supports(
        text,
        anchors,
        source,
        approval,
        role,
        (_, t) => !!role || verified.test(normal(t.text)),
      )
    )
      return false;
  }
  if (!quote.test(text)) return true;
  // A discussion, availability forecast and delivery commitment differ.
  if (
    /\b(?:everything|it all|materials?) ready\b/.test(text) &&
    affirmative.test(text) &&
    uncertain.test(text)
  )
    return false;
  if (
    !affirmative.test(text) ||
    !/\b(?:send|deliver|provide|email|e-mail|text|share|prepare|ready|submit)\b/.test(text)
  )
    return true;
  const role = roleOf(text);
  if (
    !/\b(?:will|promised|committed|agreed|going)\b[^.;]{0,80}\b(?:quote|estimate|proposal|ready)\b/.test(
      text,
    ) &&
    !/\b(?:quote|estimate|proposal) (?:will|is going to)\b/.test(text)
  )
    return true;
  if (!role) return false;
  return supports(
    text,
    anchors,
    source,
    quote,
    role,
    (part) =>
      affirmative.test(part) &&
      !/\b(?:ask|check|see|find out|try|hope|request|could|might)\b/.test(part) &&
      !/\b(?:they|he|she|someone|a specialist|my colleague) will\b/.test(part) &&
      channels.every((ch) => !ch.test(text) || ch.test(part)) &&
      /\b(?:send|deliver|provide|email|e-mail|text|share|prepare|ready|submit)\b/.test(part),
  );
}
export function supportedTerms(text: string, anchors: number[], source: Evidence[]) {
  return units(text).every((part) => supportedUnit(part, anchors, source));
}
// Salvage only a separately grounded statement, without carrying over a
// possible delivery date, commitment, recipient or price.
export function independentQuoteContext(text: string, anchors: number[], source: Evidence[]) {
  const proposed = normal(text);
  if (!quote.test(proposed) || roleOf(proposed) !== "rep" || !affirmative.test(proposed)) return "";
  const turns = anchors.map((i) => source[i]).filter((t) => t && screenedField(t.text));
  const reps = turns.filter((t) => t.speaker === "rep");
  if (
    source.some(
      (t) =>
        t.speaker !== "unknown" &&
        /\b(?:cancel\w*|correction|do not send|don't send|never mind|no longer|withdraw\w*)\b/i.test(
          t.text,
        ),
    )
  )
    return "";
  const possible = proposed.match(
    /^(?:the )?(?:seller|rep) said (?:the )?specialist could (?:provide|prepare|give) a quote(?= and |[;,])/,
  );
  if (
    possible &&
    reps.some(
      (t) =>
        /\bspecialist\w*\b.{0,120}\b(?:could|can|may|might)\b.{0,120}\bquote\b/i.test(t.text) &&
        !/\b(?:not|can't|won't|cannot|never)\b/i.test(t.text),
    )
  ) {
    return "The seller said a specialist might provide a quote.";
  }
  // Permission to email and a promise to email can be explicit even
  // when the proposed contents are uncertain.
  if (
    /\bemail\b/.test(proposed) &&
    reps.some(
      (t) =>
        /\b(?:i'll|i will|we'll|we will)\b.{0,95}\bemail\b/.test(normal(t.text)) &&
        !uncertain.test(normal(t.text)),
    ) &&
    turns.some(
      (t) =>
        t.speaker === "customer" &&
        /\b(?:go ahead and send|you can send|please send|please email|you can email)\b.{0,35}\bemail\b/i.test(
          t.text,
        ) &&
        !uncertain.test(normal(t.text)),
    )
  ) {
    const personal = reps.some(
      (t) =>
        /\b(?:i'll|i will|we'll|we will) (?:send (?:you )?(?:an |the )?email|email you)\b/.test(
          normal(t.text),
        ) && !uncertain.test(normal(t.text)),
    );
    return personal
      ? "The buyer accepted an email and the seller agreed to send one."
      : "The buyer agreed to receive an email.";
  }
  return "";
}
export function supportedPractice(source: Evidence[], anchors: number[], lines: string[]) {
  const buyer = anchors
    .map((i) => source[i])
    .filter((t) => t?.speaker === "customer" && screenedField(t.text))
    .map((t) => normal(t.text));
  return lines.every((line) =>
    units(line).every((part) => {
      if (eligibility.test(part) && !buyer.some((t) => eligibility.test(t))) return false;
      if (
        /\b(?:if they (?:say|ask|mention)|would you like to verify whether)\b/.test(part) &&
        !deadline.test(part)
      )
        return true;
      return assertedScope(part, anchors, source);
    }),
  );
}
