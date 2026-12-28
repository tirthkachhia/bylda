// Only buyer evidence cited by the reviewed finding can support assumptions.
// A manager note, rep's pitch or the hypothetical reply cannot supply them.
const unsupported = [
  /\b(?:los(?:e|es|ing|t)|loss|missing|misplac\w*|disappear\w*)\b/i,
  /\b(?:breaks?|broken|outages?|fails?|failure|failed|crash\w*|downtime)\b/i,
  /\b(?:slow\w*|delays?|late|waiting|stuck|missed deadlines?)\b/i,
  /\b(?:mistakes?|errors?|wrong|inaccurate|incorrect|redo|rework)\b/i,
  /\b(?:frustrat\w*|struggl\w*|unhappy|annoy\w*|dissatisfied)\b/i,
  /\b(?:overcharg\w*|hidden fees?|overpay\w*)\b/i,
];
const speed =
  /\b(?:speed|quick\w*|fast\w*|reliab\w*|responsiv\w*|right away|minutes?|immediate\w*|same day)\b/i;
const support = /\b(?:service|support|help desk|answers?|respon\w*|resolved?|solved?)\b/i;
const summary =
  /\b(?:summary|summari[sz]\w*|recap|overview|outline|short (?:note|version)|brief (?:note|description)|one[ -]liner)\b/i;
const relay =
  /\b(?:pass|forward|include|share|relay|tell|convey|leave|mention|send|message|note|handoff|wording|add|clarify|cover|explain|details?|summary|summari[sz]\w*|recap|outline|helpful|useful|missed|missing|clear|accurate|correct|enough)\b/i;
const calendarReference =
  /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tomorrow|tonight|(?:next|this) (?:week|month)|noon|midnight|morning|afternoon|evening)\b/gi;
const agreed =
  /\b(?:you (?:picked|chose|selected|agreed|confirmed|accepted|booked|scheduled)|we (?:confirmed|agreed|booked|scheduled)|(?:it|that|time|call|appointment|meeting)(?: is|[’']s) (?:confirmed|booked|scheduled|locked in))\b/i;
function inventedTiming(text: string, cited: string[]) {
  // An invitation alone cannot substantiate a booking. When a day is
  // ambiguous, preserve the reviewed practice instead of inferring consent.
  if (
    agreed.test(text) ||
    /\b(?:at|around|by) (?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:o[’']clock|am|pm)\b/i.test(
      text,
    )
  )
    return true;
  for (const token of text.toLowerCase().match(calendarReference) ?? []) {
    if (
      token === "today" &&
      /\b(?:do you|are you|how|what|which)\b/i.test(text) &&
      !/\b(?:work[s]?|call|invite|book|meeting|calendar|appointment|schedule|confirm|today at)\b/i.test(
        text,
      )
    )
      continue;
    const mentions = cited
      .flatMap((t) => t.toLowerCase().split(/[.!?;]/))
      .filter((t) => t.match(calendarReference)?.includes(token));
    if (
      !mentions.length ||
      mentions.some((t) =>
        /\b(?:not|never|no|maybe|unavailable|can't|can’t|cannot|won't|won’t|doesn't|doesn’t|might|tentative|preferably)\b/.test(
          t,
        ),
      )
    )
      return true;
    if (
      !mentions.some((t) =>
        /\b(?:works|will work|sounds good|fine|great|perfect|good for me|please send|call me|send (?:me|the|a|an)|let['’]s|put it on|book it|i can do)\b/.test(
          t,
        ),
      )
    )
      return true;
  }
  return false;
}
export function rehearsalConstraints(method: string, cited: string[]) {
  const fastSupport =
    cited.some((t) => speed.test(t) && support.test(t)) ||
    (cited.some((t) => support.test(t)) &&
      cited.some(
        (t) =>
          /\b(?:minutes?|right away|same day)\b/i.test(t) &&
          /\b(?:solved|resolved|taken care of)\b/i.test(t),
      ));
  const messenger = method === "relay";
  const cue = [
    messenger &&
      "The contact is a messenger. Give one short summary, then ask only about forwarding it or any missing detail. Never ask them to justify another person's role, priorities or reasons. Do not offer a second summary.",
    fastSupport &&
      "The buyer already values prompt support. Acknowledge this. Ask about a concrete example or how to verify service before switching, never what support or response speed they want.",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    cue,
    rejects(question: string, when: string, follow: string) {
      if (inventedTiming(question + " " + follow, cited)) return true;
      if (
        unsupported.some(
          (pattern) => pattern.test(question + " " + follow) && !cited.some((t) => pattern.test(t)),
        )
      )
        return true;
      if (messenger) {
        if (
          /\b(?:why|how come|what makes|what led|what prompted|budget|afford|sign off|decide|decision maker)\b/i.test(
            question + " " + follow,
          )
        )
          return true;
        if (!relay.test(question) || !relay.test(follow)) return true;
        if (summary.test(question) && summary.test(follow)) return true;
        // A follow-up should advance the handoff, even if the model has
        // paraphrased the opening phrase of the same message.
        const terms = (s: string) => new Set(s.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []);
        const opening = terms(question);
        const shared = [...terms(follow)].filter(
          (w) =>
            opening.has(w) &&
            !relay.test(w) &&
            !/^(?:that|this|they|your|could|them|would|with|from|when|what|which|should|about|there|their)$/.test(
              w,
            ),
        );
        if (shared.length >= 3) return true;
        if (
          summary.test(when) &&
          /\b(?:another|again|also|second)\b/i.test(follow) &&
          summary.test(follow)
        )
          return true;
      }
      if (fastSupport) {
        for (const line of [question, follow]) {
          const ask = line.split(/[.!;]/).at(-1) ?? line;
          if (
            support.test(ask) &&
            /\b(?:which part of (?:the )?(?:support|service)|what (?:kind|type|level|sort) of|how (?:quick\w*|fast|soon|long)|what (?:response|turnaround|support)|which (?:service|support)|what (?:matters|would you (?:want|need|expect))|what does (?:good|quick|fast|reliable))\b/i.test(
              ask,
            )
          )
            return true;
        }
      }
      return false;
    },
  };
}
