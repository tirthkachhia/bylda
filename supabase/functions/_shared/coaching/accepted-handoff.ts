import type { Evidence } from "./behavior-intelligence.ts";
import { calendarDayPattern, normalizeSpokenDates } from "./date-evidence.ts";
import { isBuyerRefusal } from "./refusal.ts";
import { screenedField } from "./sales-context.ts";

const weekday = "(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)";
const deliveryDate = "((?:by|on) (" + weekday + ")(?:,? (" + calendarDayPattern + "))?)";
const deliverable =
  "(?:the|a) (?:setup checklist|updated redline|draft contract|revised agreement|pricing sheet|written refund terms|written confirmation)";
const send = new RegExp(
  "^(?:okay[., ]+)?(?:i|we) (?:can|will) (send|email) (" +
    deliverable +
    ") " +
    deliveryDate +
    "[.!]?$",
  "i",
);
const update = new RegExp(
  "^(?:okay[., ]+)?(?:i|we) (?:can|will) (?:get back to you|follow up) " +
    deliveryDate +
    " with what billing confirms in writing[.!]?$",
  "i",
);
const updatedOrWithdrawn =
  /\b(?:actually|instead|correction|i meant|no longer|cancel\w*|reschedul\w*|(?:don’t|don't|do not) (?:send|email|follow up))\b/i;
const qualified = /^(?:but\b|(?:and )?(?:only if|if|unless|provided|subject to|assuming)\b)/i;
const weekdays = new RegExp("\\b" + weekday + "\\b", "gi");

export function acceptedHandoff(source: Evidence[], visible: ReadonlySet<number>) {
  for (let index = source.length - 2; index >= Math.max(0, source.length - 20); index--) {
    const seller = source[index];
    const buyer = source[index + 1];
    if (seller.speaker !== "rep" || buyer.speaker !== "customer") continue;
    const tail = source.slice(index);
    if (
      tail.some(
        (turn) =>
          !visible.has(turn.turn_id) || turn.speaker === "unknown" || !screenedField(turn.text),
      ) ||
      tail.slice(1).some((turn) => updatedOrWithdrawn.test(turn.text)) ||
      tail.slice(1).some((turn) => turn.speaker === "customer" && isBuyerRefusal(turn.text))
    )
      continue;

    const offer = normalizeSpokenDates(seller.text.trim()).replace(/\b(i|we)['’]ll\b/gi, "$1 will");
    const delivery = offer.match(send);
    const billing = delivery ? null : offer.match(update);
    const day = delivery?.[4] ?? billing?.[2];
    const date = delivery?.[3] ?? billing?.[1];
    if (!day || !date) continue;
    const response =
      buyer.text
        .trim()
        .match(/^[^.!?]+/)?.[0]
        .trim() ?? "";
    const following = buyer.text
      .trim()
      .slice(response.length)
      .replace(/^[.!?\s]+/, "");
    const accepted = new RegExp(
      "^(?:(?:yes,? )?please (?:send|email) (?:that|it) (?:by |on )?" +
        day +
        "|(?:yes,? )?" +
        day +
        " (?:is fine|works(?: for (?:me|us))?))[.!]?$",
      "i",
    );
    if (!accepted.test(response) || qualified.test(following)) continue;
    if (
      tail.slice(2).some((turn) => {
        const later = turn.text.trim();
        if (qualified.test(later)) return true;
        return (
          /\b(?:send|email|get back|follow up)\b/i.test(later) &&
          (turn.speaker === "rep" || /\b(?:please|you|it|that)\b/i.test(later)) &&
          (later.match(weekdays) ?? []).some((other) => other.toLowerCase() !== day.toLowerCase())
        );
      })
    )
      continue;
    const action = delivery
      ? delivery[1].toLowerCase() + " " + delivery[2].toLowerCase()
      : "follow up with what billing confirms in writing";
    return {
      text: "The rep agreed to " + action + " " + date + ".",
      evidence: [seller.turn_id, buyer.turn_id],
    };
  }
  return null;
}
