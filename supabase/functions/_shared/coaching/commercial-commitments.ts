import { acceptedHandoff } from "./accepted-handoff.ts";
import type { Evidence } from "./behavior-intelligence.ts";
import { calendarDayPattern, normalizeSpokenDates } from "./date-evidence.ts";
import { screenedField } from "./sales-context.ts";

// These predicates protect concrete commercial actions. A question about
// an object is not a commitment, nor is an offer to look into something.
const verbs: Record<string, string> = {
  send: "send sent email emailed mail mailed text texted deliver delivered provide provided give gave share shared issue issued",
  forward: "forward forwarded",
  countersign: "countersign countersigned",
  finalize: "finalize finalized finalise finalised",
  authorize: "authorize authorized authorise authorised approve approved",
  transfer: "transfer transferred",
  purchase: "purchase purchased buy bought",
  enroll: "enroll enrolled enrol",
  distribute: "distribute distributed",
  sign: "sign signed execute executed",
  submit: "submit submitted file filed",
  pay: "pay paid",
  charge: "charge charged debit debited",
  refund: "refund refunded reimburse reimbursed",
  apply: "apply applied",
  waive: "waive waived",
  offer: "offer",
  grant: "grant granted",
  activate: "activate activated enable enabled configure configured",
  extend: "extend extended",
  renew: "renew renewed",
  cancel: "cancel canceled cancelled terminate terminated",
  ship: "ship shipped dispatch dispatched",
  install: "install installed",
  implement: "implement implemented",
  start: "start started launch launched",
  prepare: "prepare prepared draft drafted",
  review: "review reviewed",
  upload: "upload uploaded",
  return: "return returned",
  process: "process processed",
  schedule: "schedule scheduled book booked",
  complete: "complete completed",
  release: "release released",
};
const actions = new Map(
  Object.entries(verbs).flatMap(([key, words]) => words.split(" ").map((w) => [w, key] as const)),
);
const actionWords = [...actions.keys()].join("|");
const actorWords =
  "legal team|support team|sales team|finance team|billing team|i|we|both|buyer|customer|client|seller|rep|representative|manager|director|specialist|accountant|owner|team|finance|legal|board|partner|vendor|provider|agent|colleague|administrator|company|supervisor|coordinator|engineer|installer|broker|underwriter|insurer";
const actorPattern = new RegExp("\\b(" + actorWords + ")\\b", "g");
const objectPattern =
  /\b(?:setup checklists?|checklists?|updated redlines?|redlines?|written refund terms?|refund terms?|written confirmations?|order forms?|purchase orders?|sales orders?|service agreements?|service contracts?|signed contracts?|draft contracts?|employment contracts?|contract amendments?|contract renewals?|pricing sheets?|price lists?|license keys?|insurance policies|policy documents?|billing statements?|contracts?|agreements?|amendments?|nda|sow|statements? of work|brochures?|catalogs?|catalogues?|prototypes?|materials?|funds|incentives?|certifications?|deliverables?|deals?|enrollments?|seats?|training|bills?|balances?|prices?|price reductions?|rates?|rate sheets?|pricing|price proposals?|proposal documents?|links?|meeting links?|demo links?|access codes?|proposals?|quotes?|estimates?|invoices?|forms?|paperwork|documents?|applications?|renewals?|refunds?|deposits?|payments?|late fees?|service fees?|processing fees?|setup fees?|activation fees?|fees?|cards?|(?<!tax[ -])credits?|discounts?|trials?|subscriptions?|licenses?|software|equipment|samples?|products?|shipments?|orders?|packages?|devices?|hardware|installations?|policies|policy|onboarding|implementation|demos?|demonstrations?|receipts?|reports?|statements?|specifications?|certificates?|warranties|warranty|reimbursements?|replacements?|vouchers?|coupons?|rebates?|checks?(?![ -]in))\b/g;
const marker =
  /\b(?:will|shall|guarantees? to|undertakes to|has undertaken to|is going to|going to|promise(?:d)? to|committed to|agreed to|undertook to|is set to|is scheduled to|are scheduled to|would|has|have|had)\b/g;
const negative =
  /\b(?:not|never|no longer|won't|wouldn't|can't|cannot|didn't|doesn't|hasn't|haven't|don't|doesn't|isn't|aren't|couldn't|shouldn't|failed to|declined to|refused to)\b/;
const tentative =
  /\b(?:may|might|could|possibly|probably|hopefully|perhaps|maybe|tentative|can|pending|would need|plan to|plans to|trying to|intend to|intends to|think|expect|hope|aim to|want to|asked to|offered to)\b/;
const reported = /\b(?:said|stated|reported|told us|told me|says|reports|according to)\b/;
const normal = (s: string) =>
  normalizeSpokenDates(s)
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/\b(i|we|you|he|she|they)'ll\b/g, "$1 will")
    .replace(/\be-mail/g, "email")
    .replace(/\bset up\b/g, "configure")
    .replace(
      /\bend(ed)? (?=(?:(?:our|your|their|the|a) )?(?:trial|agreement|subscription|contract|license)\b)/g,
      (_, past) => (past ? "terminated " : "terminate "),
    )
    .replace(/\b(?:the |our )?specialists\b/g, "specialist")
    .replace(/\b(?:am|is|are) going to\b/g, "will")
    .replace(/\b(?:i|we) have already\b/g, (subject) => subject.slice(0, subject.indexOf(" ")))
    .replace(
      /\b(?:will|shall) have (?:the |our |my )?(manager|specialist|team|director|accountant|owner) (?:to )?(?=send|email|text|mail|deliver|submit|forward|issue)/g,
      (_, role) => role + " will ",
    )
    .replace(/\b(?:if|once) (?:it is |it's )?approved\b/g, (m) =>
      m.startsWith("if") ? "if approved" : "once approved",
    )
    .replace(/\s+/g, " ")
    .trim();
const channelMap: Record<string, RegExp> = {
  whatsapp: /\bwhatsapp\b/,
  slack: /\bslack\b/,
  fax: /\bfax\b/,
  check: /\b(?:by|via) (?:a )?check\b/,
  email: /\bemail(?:ed)?\b/,
  sms: /\b(?:text(?:ed)?|sms)\b/,
  portal: /\bportal\b/,
  post: /\b(?:mailed?|mail|post|postal)\b/,
  phone: /\b(?:phone|telephone)\b/,
  courier: /\bcourier\b/,
  inPerson: /\bin person\b/,
};
const timePattern =
  /\b(?:(?:next |this |by |before |after )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tomorrow|yesterday|tonight|(?:next|this|last) (?:week|month|quarter|year)|morning|afternoon|evening|noon|midnight|(?:within|in) (?:\d+|one|two|three|four|five|six) (?:business )?(?:hours?|days?|weeks?|months?)|(?:by |at |before |after )?\d{1,2}(?::\d\d)?(?: ?[ap]\.?m\.?)?)\b/g;
const namedDate = new RegExp("\\b" + calendarDayPattern + "\\b", "g");
function actorOf(s: string, speaker?: Evidence["speaker"]) {
  const a = [...s.matchAll(actorPattern)].at(-1)?.[0];
  if (!a) return "";
  if (a === "i" || a === "we") return speaker ?? "rep";
  if (["rep", "agent", "representative", "seller"].includes(a)) return "rep";
  if (["buyer", "client", "customer"].includes(a)) return "customer";
  return a;
}
function terms(body: string, pattern: RegExp) {
  return [...body.matchAll(pattern)].map((m) => m[0]);
}
function details(s: string, verb: string) {
  const channels = Object.keys(channelMap).filter((k) => channelMap[k].test(s));
  const times = [...terms(s, namedDate), ...terms(s.replace(namedDate, ""), timePattern)].map((t) =>
    t.replace(/:00\b/, "").replace(/[. ]/g, ""),
  );
  const money = [
    ...s.matchAll(/(?:[$£€]\s?\d[\d,.]*|\d+(?:\.\d+)?\s?(?:%|dollars?|percent))/g),
  ].map((m) => m[0].replace(/[, ]/g, ""));
  const objects = terms(s, objectPattern).map((o) => o.replace(/ies$/, "y").replace(/s$/, ""));
  if (
    !objects.length &&
    ["refund", "pay", "charge", "waive", "purchase", "cancel", "renew", "transfer"].includes(verb)
  )
    objects.push(verb);
  const recipients = [
    ...s.matchAll(
      new RegExp("\\b(?:to|for) (?:(?:my|our|the|your|a) )?(" + actorWords + ")\\b", "g"),
    ),
  ].map((m) => actorOf(m[1]));
  return { channels, times, money, objects, recipients };
}
function predicate(text: string) {
  const match = text.match(
    /^(if|once|provided(?: that)?|when|after|subject to|upon|unless) ([^,]+),\s*(.+)$/,
  );
  if (match) return { condition: match[1] + " " + match[2], main: match[3] };
  const suffix = text.match(
    /^(.+?)\s+(if|once|provided(?: that)?|when|subject to|upon|unless|after (?:legal|finance|approval|signature|review|payment|confirmation|signing|receipt|you|we|they)|provided|only if|as long as|assuming)\b(.*)$/,
  );
  return suffix
    ? { condition: suffix[2] + suffix[3], main: suffix[1] }
    : { condition: "", main: text };
}
const act = new RegExp("\\b(" + actionWords + ")\\b", "g");
const splitActions = new RegExp(
  "(?:,? (?:and|then|but|instead|however|while|yet|so) (?:then )?|, )(?=(?:(?:the|our|your|a|my|his|her) )?(?:(?:" +
    actorWords +
    "|they|he|she) )?(?:will|shall|promised|agreed|committed|has|had|would|call|meet|speak|talk|reports?|reported|mentions?|mentioned|" +
    actionWords +
    ")\\b)",
);
type Commitment = {
  actor: string;
  reporter: string;
  action: string;
  status: string;
  condition: string;
  objects: string[];
  times: string[];
  channels: string[];
  money: string[];
  recipients: string[];
};
const relativeCommitment = new RegExp(
  "^(?: (?:that|which))? ((?:the |our |your |my |a )?(?:" +
    actorWords +
    ")) (will|shall) (" +
    actionWords +
    ")\\b([^,.!?;]*)",
);
function expandRelativeCommitments(text: string) {
  return [...text.matchAll(objectPattern)].flatMap((object) => {
    const relative = text.slice(object.index + object[0].length).match(relativeCommitment);
    return relative
      ? [relative[1] + " " + relative[2] + " " + relative[3] + " the " + object[0] + relative[4]]
      : [];
  });
}
function extract(line: string, speaker?: Evidence["speaker"]) {
  const claims: Commitment[] = [];
  const segments = normal(line).split(/(?<=[.!?;])\s+/);
  const expanded = segments.flatMap((segment) =>
    speaker && segment.endsWith("?") ? [] : expandRelativeCommitments(segment),
  );
  for (const segment of [...segments, ...expanded]) {
    const premise = segment.match(/^(?:since|given that|now that) ([^,?]+),\s*.+\?$/)?.[1];
    if (premise && speaker) continue;
    const sentence = premise ?? segment;
    if (sentence.endsWith("?") && !/^(?:i|we|the|our)\b/.test(sentence)) continue;
    if (speaker && sentence.endsWith("?")) continue;
    let previous: Commitment | undefined;
    const outer = predicate(sentence.replace(/[.!?]+$/, ""));
    for (const raw of outer.main.split(splitActions)) {
      const { condition, main } = predicate(raw);
      const found = [...main.matchAll(act)];
      const primaryModal = [...main.matchAll(marker)].find(
        (m) => m[0] !== "has" && m[0] !== "have" && m[0] !== "had",
      );
      const step = found.find(
        (m) =>
          (!primaryModal || m.index! > primaryModal.index!) &&
          (!["email", "text", "mail", "check"].includes(m[0]) ||
            !/(?:an?|the|via|by|in) $/.test(main.slice(0, m.index))),
      );
      if (!step) {
        previous = undefined;
        continue;
      }
      const verb = step[0],
        action = actions.get(verb)!;
      // An offered meeting is not a confirmed booking. A promised copy
      // describes a future document, not a past submission.

      if (
        /\b(?:promised|requested|asked for) (?:an? |the )?$/.test(main.slice(0, step.index)) &&
        /ed$/.test(verb)
      )
        continue;
      const before = main.slice(0, step.index),
        after = main.slice(step.index! + verb.length);
      const modal = [...before.matchAll(marker)].at(-1);
      const passive = /\b(?:be|been|was|were|is|are) $/.test(before);
      const actorText = passive
        ? (after.match(/\bby (?:the |our |a )?([a-z]+)\b/)?.[1] ?? "")
        : before;
      const actor =
        actorOf(actorText, speaker) ||
        (!before.trim() || /^(?:will|shall) $/.test(before) ? previous?.actor : "") ||
        "";
      const report = before.match(reported);
      const reporter = report ? actorOf(before.slice(0, report.index), speaker) : "";
      const done =
        /(?:ed|sent|paid|bought|gave)$/.test(verb) &&
        (!passive || !modal || /^(?:have|has|had)$/.test(modal[0]));
      const inherit = !before.trim() && previous;
      if (!done && modal && /^(?:have|has|had)$/.test(modal[0])) continue;
      const status = done ? "completed" : modal ? "promised" : inherit ? previous!.status : "";
      if (
        !status ||
        negative.test(main) ||
        tentative.test(before) ||
        (!report && modal?.[0] === "would")
      )
        continue;
      if (
        modal &&
        /\b(?:ask|check|see|try|request|find out|discuss|consider|look into|confirm whether|help|able to|arrange for)\b/.test(
          before.slice(modal.index),
        )
      )
        continue;
      if (
        !modal &&
        done &&
        /\b(?:want|needs?|require|requested|asked|please|should|must|if|whether|to be)\b/.test(
          before,
        )
      )
        continue;
      const data = details(passive ? main : verb + after, action);
      // Existing approval and first-party acceptance guards own the completed state.
      if (action === "authorize" && done) continue;
      // A callback, mention of a policy number and a request for information
      // are not promises to deliver the underlying policy or application.
      // Existing approval checks still apply to reported outcomes.
      // Use only active or attributed actions for this secondary check.
      if (!actor && reporter && passive && done && /\b(?:submitted|approved)\b/.test(verb))
        continue;
      if (
        !data.objects.length ||
        /\b(?:policy (?:number|information)|application (?:status|information)|order (?:status|number))\b/.test(
          after,
        )
      )
        continue;
      if (
        /^\s+(?:a |an |the )?(?:reminder|confirmation|link|invitation|email|message|text|instructions|information) (?:for|to|regarding|about)\b/.test(
          after,
        )
      )
        continue;
      previous = {
        actor,
        reporter,
        action,
        status,
        condition: condition || outer.condition,
        ...data,
      };
      claims.push(previous);
    }
  }
  return claims;
}
const includesAll = (need: string[], have: string[]) => need.every((v) => have.includes(v));
function sameEvent(c: Commitment, e: Commitment) {
  return (
    c.actor !== "" &&
    c.actor === e.actor &&
    c.action === e.action &&
    c.status === e.status &&
    (!c.reporter || c.reporter === e.reporter) &&
    c.condition === e.condition &&
    includesAll(c.objects, e.objects) &&
    includesAll(c.times, e.times) &&
    includesAll(c.money, e.money) &&
    includesAll(c.recipients, e.recipients) &&
    includesAll(c.channels, e.channels)
  );
}
// Ordinary follow-up materials and a scheduling link may be described
// across the adjacent offer and acceptance. Never apply this to a named
// document, a price, a third-party sender, or a precise delivery time.
function emailArrangement(c: Commitment, turns: Evidence[]) {
  if (
    c.actor !== "rep" ||
    c.action !== "send" ||
    c.status !== "promised" ||
    c.condition ||
    c.reporter ||
    c.times.length ||
    c.money.length ||
    c.channels.length !== 1 ||
    c.channels[0] !== "email" ||
    c.objects.length !== 1 ||
    !["material", "link"].includes(c.objects[0])
  )
    return false;
  const request = turns.some(
    (t) => t.speaker === "customer" && /\b(?:send|submit|forward)\b.{0,85}\bemail\b/i.test(t.text),
  );
  if (!request) return false;
  return turns.some((t) => {
    if (t.speaker !== "rep") return false;
    const s = normal(t.text);
    if (
      negative.test(s) ||
      tentative.test(s) ||
      /\b(?:if|unless|might|maybe|ask|check|pending|depends)\b/.test(s)
    )
      return false;
    if (c.objects[0] === "material")
      return /\byou will (?:receive|start seeing|get)\b.{0,45}\bemails?\b/.test(s);
    return (
      /\b(?:send|shoot)\b.{0,36}\bemail\b.{0,75}\bcalendar\b/.test(s) &&
      turns.some(
        (a) => a.speaker === "rep" && /\b(?:send|put|share) (?:a |the )?link\b/i.test(a.text),
      )
    );
  });
}
export function supportedCommitments(line: string, anchors: number[], source: Evidence[]) {
  const claims = extract(line);
  if (!claims.length) return true;
  const support = anchors
    .map((i) => source[i])
    .filter((t) => t?.speaker !== "unknown" && t && screenedField(t.text));
  const accepted = claims.some(
    (c) => c.actor === "rep" && c.action === "send" && c.status === "promised",
  )
    ? acceptedHandoff(source, new Set(source.map((t) => t.turn_id)), new Set(anchors))
    : null;
  const acceptedClaims = accepted ? extract(accepted.text) : [];
  return claims.every(
    (c) =>
      acceptedClaims.some((approved) => sameEvent(c, approved)) ||
      emailArrangement(c, support) ||
      support.some((t) => {
        const candidates = extract(t.text, t.speaker);
        if (
          /\b(?:correction|instead|actually|i meant)\b/.test(normal(t.text)) &&
          candidates.some(
            (e) =>
              e.action === c.action &&
              e.objects.some((o) => c.objects.includes(o)) &&
              !sameEvent(c, { ...e, reporter: e.reporter || t.speaker }),
          )
        )
          return false;
        if (
          !candidates.some(
            (e) =>
              (!e.reporter || c.reporter === e.reporter) &&
              sameEvent(c, { ...e, reporter: e.reporter || t.speaker }),
          )
        ) {
          // Keep the existing narrow quote path for reported future speech.
          // An explicitly linked day or channel must still match the actor.
          if (
            !(
              c.reporter === t.speaker &&
              c.actor === "specialist" &&
              c.action === "send" &&
              c.status === "promised" &&
              c.objects.length === 1 &&
              c.objects[0] === "quote" &&
              !c.times.length &&
              !c.channels.length &&
              !c.condition &&
              /\bthey(?:'ll| will) (?:give|send|provide) (?:you )?(?:a |the )?quote\b/.test(
                normal(t.text),
              ) &&
              /\bspecialists?\b/i.test(t.text) &&
              !negative.test(normal(t.text)) &&
              !/\b(?:if|unless|might|may|possibly)\b/.test(normal(t.text))
            )
          )
            return false;
        }
        return !source.slice(t.turn_id + 1).some((next) => {
          const later = normal(next.text);
          const documentDelivery =
            c.action === "send" &&
            c.objects.some((object) =>
              /\b(?:checklist|redline|contract|agreement|pricing sheet|refund term|written confirmation)\b/.test(
                object,
              ),
            );
          if (
            documentDelivery &&
            next.speaker !== "unknown" &&
            /\b(?:make that (?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:can't|cannot|won't|do not|don't) (?:send|email) (?:it|that)|not (?:you|me))\b/.test(
              later,
            )
          )
            return true;
          return (
            next.speaker !== "unknown" &&
            /\b(?:correction|instead|actually|no longer|cancel\w*|retracted|withdrawn|not|won't|do not|don't|reschedul\w*)\b/.test(
              later,
            ) &&
            c.objects.some((o) => terms(later, objectPattern).includes(o))
          );
        });
      }),
  );
}

export function reviewCommercialCopy(text: string, anchors: number[], source: Evidence[]) {
  if (supportedCommitments(text, anchors, source)) return text;
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .filter((sentence) => supportedCommitments(sentence, anchors, source))
    .join(" ");
}
