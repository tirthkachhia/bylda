import type { Evidence } from "./behavior-intelligence.ts";
import { isBuyerRefusal } from "./refusal.ts";
import { screenedField } from "./sales-context.ts";

// Recover a closing exchange only when both speakers independently state
// the same slot. Keep the qualifiers spoken. A weekday is not a calendar
// date, and an unqualified hour is neither AM nor PM.
const day = "(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)";
const hours = "one two three four five six seven eight nine ten eleven twelve".split(" ");
const slot =
  "(" +
  day +
  " at (?:" +
  hours.join("|") +
  "|(?:1[0-2]|0?[1-9])(?::[0-5]\\d)?)(?: (?:am|pm|in the morning|in the afternoon|in the evening))?(?: (?:Eastern|Central|Mountain|Pacific)(?: time)?| (?:ET|CT|MT|PT|EST|CST|MST|PST|EDT|CDT|MDT|PDT))?)";
const offerCall = new RegExp(
  "^(?:yes |okay |sure )?(?:i|we) can call you (?:back )?(?:on )?" +
    slot +
    "(?: does that work(?: for you)?\\??)?$",
  "i",
);
const requestCall = new RegExp(
  "^(?:yes |okay |sure )?please call (?:me|us) (?:back )?(?:on )?" +
    slot +
    "(?: thanks| thank you)?$",
  "i",
);
const askCall = new RegExp(
  "^(?:actually |instead )?(?:can|could|would) you (?:please )?call (?:me|us) (?:back )?(?:on )?" +
    slot +
    "(?: instead)?\\??$",
  "i",
);
const confirmCall = new RegExp(
  "^(?:yes |okay |sure |absolutely )?(?:i|we) (?:will|can) call you (?:back )?(?:on )?" +
    slot +
    "$",
  "i",
);
const confirmSlot = new RegExp(
  "^(?:yes |okay |sure )?" + slot + " (?:works(?: for me| for us)?|is fine|it is|sounds good)$",
  "i",
);
const propose = new RegExp(
  "^(?:actually )?(?:" +
    day +
    " is full )?(?:let's do|(?:could|can) we do|how about|make (?:it|that)) (?:on )?" +
    slot +
    "(?: instead)?\\??$",
  "i",
);
const show = new RegExp(
  "^(?:yes |sure |okay )?" +
    slot +
    "(?: works(?: for me| for us)?| is fine| sounds good)? (?:i|we) will (?:show you|walk you through) (the (?:export|workflow|report|dashboard|software|app|platform|integration|demo|product|system|setup|feature|process|tool|portal|pricing|proposal|options)) then$",
  "i",
);
const assent =
  /^(?:yes )?(?:that works(?: for me| for us)?|sounds good|perfect|works for me|great)(?: thanks| thank you)?$/i;
const closing = /^(?:thanks|thank you|bye|goodbye|great thank you)(?: bye| goodbye)?$/i;
const restriction =
  /\b(?:wait for|only if|pending approval|hold off|email only|text only|only (?:email|text)|no calls|unless|before (?:calling|you call))\b/i;
function normalize(text: string) {
  return text
    .trim()
    .replaceAll("’", "'")
    .replace(/\b(i|we)'ll\b/gi, "$1 will")
    .replace(/\b([ap])\.m\./gi, "$1m")
    .replace(/[!.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
const key = (text: string) =>
  text
    .toLowerCase()
    .replace(/\bat (\w+)(?= |$)/, (_, value: string) => {
      const hour = hours.indexOf(value);
      return "at " + (hour >= 0 ? hour + 1 : value);
    })
    .replace(/:00\b/, "");
const spoken = (text: string) =>
  text.replace(
    /^\w+|\b(?:Eastern|Central|Mountain|Pacific)\b/gi,
    (word) => word[0].toUpperCase() + word.slice(1).toLowerCase(),
  );

// A request alone is not consent to a different time or an additional action.
function closingAgreement(source: Evidence[], end: number) {
  if (end < 1) return;
  const last = source[end],
    prior = source[end - 1];
  const before = normalize(prior.text),
    after = normalize(last.text);
  if (last.speaker === "rep" && prior.speaker === "customer") {
    const request = askCall.exec(before) ?? requestCall.exec(before);
    const accepted = confirmCall.exec(after) ?? confirmSlot.exec(after);
    if (request && accepted && key(request[1]) === key(accepted[1])) {
      return { action: "call the buyer", time: request[1], start: end - 1 };
    }
    return;
  }
  if (last.speaker !== "customer" || prior.speaker !== "rep") return;
  const offer = offerCall.exec(before),
    request = requestCall.exec(after);
  if (offer && request && key(request[1]) === key(offer[1])) {
    return { action: "call the buyer", time: request[1], start: end - 1 };
  }
  const demo = show.exec(before);
  if (!demo || !assent.test(after) || source[end - 2]?.speaker !== "customer") return;
  const proposed = normalize(source[end - 2].text);
  const selection = propose.exec(proposed);
  if (
    !selection ||
    key(selection[1]) !== key(demo[1]) ||
    proposed.toLowerCase().includes(selection[1].split(" ")[0].toLowerCase() + " is full")
  )
    return;
  return { action: "show " + demo[2].toLowerCase(), time: selection[1], start: end - 2 };
}

export function acceptedAppointment(source: Evidence[], visible?: ReadonlySet<number>) {
  let end = source.length - 1;
  while (end >= 0 && closing.test(normalize(source[end].text))) end--;
  const match = closingAgreement(source, end);
  if (
    !match ||
    source
      .slice(match.start)
      .some(
        (t, i) =>
          t.turn_id !== match.start + i ||
          (visible && !visible.has(t.turn_id)) ||
          t.speaker === "unknown" ||
          !screenedField(t.text),
      )
  )
    return;
  if (
    source.some(
      (t) => t.speaker === "customer" && (isBuyerRefusal(t.text) || restriction.test(t.text)),
    )
  )
    return;
  return {
    text: "The rep agreed to " + match.action + " on " + spoken(match.time) + ".",
    evidence: source.slice(match.start, end + 1).map((t) => t.turn_id),
  };
}

// Only re-check claims from these exchanges. Existing date-only bookings,
// seller promises and the multi-turn time picker have separate evidence rules.
const timedClaim = new RegExp("\\b" + day + "\\b", "i");
export function reviewAppointment(next: string, source: Evidence[], visible?: ReadonlySet<number>) {
  if (!next || next === "No next action could be verified.")
    return acceptedAppointment(source, visible);
  if (!timedClaim.test(next) || !/\b(?:call|callback|demo|show|meeting|appointment)\b/i.test(next))
    return;
  if (
    !source.some((t) => {
      const text = normalize(t.text);
      return t.speaker === "rep"
        ? offerCall.test(text) || show.test(text)
        : t.speaker === "customer" && (askCall.test(text) || requestCall.test(text));
    })
  )
    return;
  const match = acceptedAppointment(source, visible);
  // A separately verified detail may follow the canonical appointment.
  if (match && next.startsWith(match.text + " ")) {
    const tail = next.slice(match.text.length);
    if (!timedClaim.test(tail) && !/\b(?:call|callback|demo|meeting|appointment)\b/i.test(tail))
      return;
  }
  return match ?? { text: "", evidence: [] };
}
