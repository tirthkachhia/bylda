import type { Evidence } from "./behavior-intelligence.ts";
import { screenedField } from "./sales-context.ts";
import { isBuyerRefusal } from "./refusal.ts";

// A writer can run out of citations just before the slot is chosen. Recover
// only the linked date and time, never an uncited channel or third party.
const clock = /\b(?:1[0-2]|0?[1-9]):[0-5]\d\b/g;
const day =
  /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?: the (?:[1-9]|[12]\d|3[01])(?:st|nd|rd|th))?\b/gi;
const uncertain =
  /\b(?:no|not|never|except|unless|later|maybe|change\w*|move|instead|cancel\w*|reschedul\w*|actually|can['’]t|won['’]t|cannot|hold off|wait|different|rather|wrong|correction|tentative|depends?|withdraw|unavailable|forget it|never mind|scratch that|reconsider|may not|unable|decline|make that|other day|another day|another time)\b/i;
export function selectedTime(
  value: unknown,
  anchors: number[],
  source: Evidence[],
  visible: ReadonlySet<number>,
) {
  if (
    typeof value !== "string" ||
    !anchors.length ||
    !/\b(?:agreed|scheduled|accepted|booked|chose)\b/i.test(value)
  )
    return;
  const proposed = value.split(";")[0];
  const times = proposed.match(clock),
    dates = proposed.match(day);
  if (
    times?.length !== 1 ||
    dates?.length !== 1 ||
    uncertain.test(proposed) ||
    /\bif\b/i.test(proposed)
  )
    return;
  const i = Math.max(...anchors);
  const ids = [i - 2, i - 1, i, i + 1, i + 2];
  if (
    !ids.slice(0, 3).every((k) => anchors.includes(k)) ||
    !ids.every((k) => visible.has(k) && source[k]?.turn_id === k && screenedField(source[k].text))
  )
    return;
  const [date, confirmed, accepted, offer, choice] = ids.map((k) => source[k]);
  if (
    [date, accepted, choice].some((t) => t.speaker !== "customer") ||
    [confirmed, offer].some((t) => t.speaker !== "rep")
  )
    return;
  const spoken = (t: Evidence) => t.text.replace(/^(?:\[name\][, .]*)+/i, "").trim();
  const label = dates[0];
  if (
    spoken(date)
      .replace(/[?.!]$/, "")
      .toLowerCase() !== label.toLowerCase() ||
    !/^(?:yes|correct|right|that['’]s (?:right|correct)|exactly)(?:[, ]+that['’]s (?:right|correct))?[.! ]*$/i.test(
      spoken(confirmed),
    ) ||
    !/^(?:(?:yes|yeah|okay|ok)[, ]+)?(?:that (?:would work|works|is fine)|that['’]s (?:good|fine)|sounds good|perfect)[.! ]*$/i.test(
      spoken(accepted),
    )
  )
    return;
  const offered = offer.text.match(clock) ?? [];
  if (
    !offered.some((t) => t === times[0]) ||
    uncertain.test(offer.text) ||
    /\bif\b/i.test(offer.text) ||
    offer.text.match(day) ||
    !/\b(?:have|available|open|can do|how about|what about|offer)\b/i.test(offer.text) ||
    !/^(?:(?:i|we) (?:can do|will take|can make)|let['’]s do|make it|put (?:me|us) down for) (?:1[0-2]|0?[1-9]):[0-5]\d[.! ]*$/i.test(
      spoken(choice),
    ) ||
    spoken(choice).match(clock)?.[0] !== times[0]
  )
    return;
  // Check the complete tail for changes or missing dialogue, including opt-outs.
  for (const t of source.slice(i + 3)) {
    if (
      t.speaker === "unknown" ||
      !visible.has(t.turn_id) ||
      !screenedField(t.text) ||
      uncertain.test(t.text) ||
      isBuyerRefusal(t.text) ||
      /\b(?:if|only|unless)\b[^.!?]*(?:meet|schedule|appoint|available|confirm|time|work|make it|call|approve|\d:\d\d)|\b(?:tomorrow|today|next week|following week|week after|push back|but|pending|hold|postpone|mistake)\b/i.test(
        t.text,
      ) ||
      t.text
        .match(day)
        ?.some(
          (d) =>
            d.toLowerCase() !== label.toLowerCase() &&
            d.toLowerCase() !== label.split(" ")[0].toLowerCase(),
        ) ||
      t.text.match(clock)?.some((time) => time !== times[0])
    )
      return;
  }
  return {
    text: "The buyer chose " + times[0] + " from the times offered for " + label + ".",
    evidence: ids,
  };
}
