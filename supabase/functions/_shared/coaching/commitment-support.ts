import type { BehaviorAnalysis, Evidence } from "./behavior-intelligence.ts";

/** Only a surviving independent ending review can corroborate a split slot.
 * The original receipt must also name this action and both sides. */
export type SupportContext = {
  final: BehaviorAnalysis["final_state"];
  finalTurns: number[];
};
const clocks = (s: string) =>
  s
    .toLowerCase()
    .replace(/([ap])\.m\.?/g, "$1m")
    .match(/\b\d{1,2}:\d{2}(?:\s*[ap]m)?\b/g)
    ?.map((v) => v.replace(/\s/g, "")) ?? [];
const days = (s: string): string[] =>
  s
    .toLowerCase()
    .match(
      /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|\d{1,2}(?:st|nd|rd|th))\b/g,
    ) ?? [];
function sameSlot(a: string, b: string) {
  const base = (s: string) => s.replace(/[ap]m$/, "");
  return base(a) === base(b) && (!/[ap]m$/.test(a) || !/[ap]m$/.test(b) || a === b);
}
// A close can correct both an earlier proposal and an initial acceptance.
// Never use one participant's mention of a time to infer the other's choice.
function changedTerms(source: Evidence[], start: number, slot: string | undefined) {
  return source.slice(start).some((t) => {
    // A rep explaining how to change a booking in the future has not
    // rescinded the slot. Still scan the rest of that turn for reversals.
    const text = t.text.toLowerCase().replaceAll("’", "'");
    const words =
      t.speaker === "rep"
        ? text.replace(/\bif you (?:ever )?need to (?:cancel|reschedule)\b/g, " ")
        : text;
    if (
      /\b(?:we can't do|i can't do|no longer available|need to (?:cancel|reschedule)|won't work|can't make|that slot is gone|let's move it|not available then|scratch that)\b/.test(
        words,
      )
    )
      return true;
    return !!slot && clocks(words).some((v) => !sameSlot(v, slot));
  });
}

function supportsSlot(source: Evidence[], slot: string, action: string, context?: SupportContext) {
  if (context?.final.verification !== "transcript_observed") return [];
  const { label, evidence } = context.final;
  if (
    clocks(label).length !== 1 ||
    clocks(label).some((t) => !sameSlot(t, slot)) ||
    /\b(?:conflict\w*|uncertain|tentative|unclear|proposed only|unresolved time)\b/i.test(label)
  )
    return [];
  const relevant = evidence.filter(
    (t) =>
      source[t.turn_id]?.turn_id === t.turn_id &&
      source[t.turn_id]?.speaker === t.speaker &&
      source[t.turn_id]?.text === t.text &&
      t.speaker !== "unknown",
  );
  if (relevant.length !== evidence.length) return [];
  const matches = relevant.filter((t) => clocks(t.text).some((v) => sameSlot(v, slot)));
  if (!["rep", "customer"].every((role) => matches.some((t) => t.speaker === role))) return [];
  if (days(action).some((d) => !days(label).includes(d))) return [];
  return matches;
}
export function exchangeSupport(
  source: Evidence[],
  action: string,
  proposal: number,
  acceptance: number,
  context?: SupportContext,
) {
  const a = source[proposal],
    b = source[acceptance];
  if (!a || !b || a.turn_id !== proposal || b.turn_id !== acceptance || proposal === acceptance)
    return null;
  if (
    source[acceptance + 1]?.speaker === b.speaker &&
    /^\s*(?:but |and )?(?:only if|if|unless|provided|as long as|pending|subject to|assuming)\b/i.test(
      source[acceptance + 1].text,
    )
  )
    return null;
  if (/\b(?:only if|unless|provided that|as long as|subject to|pending|assuming)\b/i.test(b.text))
    return null;
  const slot = clocks(action);
  const matching = slot.length === 1 ? supportsSlot(source, slot[0], action, context) : [];
  if (slot.length > 1) return null;
  if (
    slot.length === 1 &&
    source.slice(acceptance).some((t) => {
      const weekday = (s: string) => days(s).filter((d) => d.endsWith("day"));
      return weekday(action).length && weekday(t.text).some((d) => !weekday(action).includes(d));
    })
  )
    return null;
  if (changedTerms(source, acceptance, slot.length === 1 ? slot[0] : undefined)) return null;
  let start = proposal;
  if (proposal > acceptance) {
    // A later recap is not a proposal. Only recover the actual adjacent
    // offer if the buyer picked exactly one offered time, repeated at close.
    const offer = source[acceptance - 1];
    if (
      !offer ||
      offer.speaker !== "rep" ||
      b.speaker !== "customer" ||
      a.speaker !== "rep" ||
      !matching.some((t) => t.turn_id === proposal) ||
      !matching.some((t) => t.turn_id === acceptance) ||
      !context?.finalTurns.includes(offer.turn_id) ||
      clocks(b.text).length !== 1 ||
      !clocks(offer.text).some((t) => sameSlot(t, slot[0])) ||
      !/\b(?:which|what time|available|we can do|would .*work)\b/i.test(offer.text) ||
      !/\b(?:go with|works|fine|let.s do|can do|will take|choose)\b/i.test(b.text)
    )
      return null;
    if (
      offer.turn_id !== acceptance - 1 ||
      /\b(?:cannot|can't|not|unavailable|withdrawn)\b/i.test(offer.text)
    )
      return null;
    start = offer.turn_id;
  }
  const additional = new Set<number>();
  if (
    matching.length &&
    context?.final.evidence.some((t) => t.turn_id === acceptance) &&
    context.final.evidence.some((t) => t.turn_id === proposal)
  ) {
    for (const t of matching) additional.add(t.turn_id);
    for (const t of context.final.evidence) {
      if (
        source[t.turn_id]?.text === t.text &&
        source[t.turn_id]?.turn_id === t.turn_id &&
        source[t.turn_id]?.speaker === t.speaker &&
        days(t.text).some((d) => days(action).includes(d)) &&
        /\b(?:let.s do|invite|will|work[s]?|can do)\b/i.test(t.text)
      )
        additional.add(t.turn_id);
    }
  }
  // A rep may clarify the delivery channel before the buyer accepts. This
  // must concern the same deliverable and cannot come from a later promise.
  const update = /\bupdate\b/i;
  if (
    context &&
    a.speaker === "rep" &&
    b.speaker === "customer" &&
    acceptance - start <= 8 &&
    update.test(action) &&
    update.test(a.text) &&
    /\bemail\b/i.test(action) &&
    !/\bemail\b/i.test(a.text) &&
    context.finalTurns.includes(start) &&
    context.finalTurns.includes(acceptance)
  ) {
    const channel = source[acceptance - 1];
    if (
      channel?.turn_id === acceptance - 1 &&
      channel.speaker === "rep" &&
      context.finalTurns.includes(channel.turn_id) &&
      update.test(channel.text) &&
      /\b(?:via email|by email|email you)\b/i.test(channel.text) &&
      !/\b(?:not|won.t|instead|unless|might)\b/i.test(channel.text) &&
      /\b(?:perfect|works|that.s great|that.s fine)\b/i.test(b.text)
    )
      additional.add(channel.turn_id);
  }
  // A buyer can approve the destination and finish the availability detail
  // in their next turn. The corroborating review must identify this exact
  // three-turn exchange, the same day, and permission to call. Never use an
  // availability fragment to create a booking, a clock time or third-party assent.
  const continuation = source[acceptance + 1];
  const reviewed = context?.final;
  const day = days(action);
  const route =
    /^call (?:the |our )?([a-z -]{2,35}?) (?:on )?(?:mon|tues|wednes|thurs|fri|satur|sun)day to (?:speak (?:with|to)|reach|talk to) (?:the )?([a-z -]{2,35}?)(?:[.;]|$)/i.exec(
      action,
    );
  const phrase = (text: string, part: string) =>
    (" " + text.toLowerCase().replace(/[^a-z-]+/g, " ") + " ").includes(
      " " + part.toLowerCase() + " ",
    );
  if (
    reviewed?.verification === "transcript_observed" &&
    a.speaker === "rep" &&
    b.speaker === "customer" &&
    proposal + 1 === acceptance &&
    continuation?.speaker === "customer" &&
    !slot.length &&
    day.length === 1 &&
    day[0].endsWith("day") &&
    route &&
    phrase(a.text, route[1]) &&
    phrase(reviewed.label, route[1]) &&
    phrase(reviewed.label, route[2]) &&
    !/\b(?:won't|don't|cannot|can't|shouldn't|not|never)\b/i.test(a.text) &&
    !/\b(?:meet\w*|agreed|confirmed|book\w*|appointment|morning|afternoon|evening|noon|will (?:take|accept)|email|send|text)\b/i.test(
      action,
    ) &&
    /\bcall\b/i.test(a.text) &&
    /\b(?:you can|please|you may) call (?:here|us|this \w+)\b/i.test(b.text) &&
    /\bbe here (?:on )?\w+day\b/i.test(continuation.text) &&
    !/\b(?:maybe|if|unless|not|might|can't|cannot|only|probably|instead|possibly|should|don't)\b|\?/i.test(
      b.text + " " + continuation.text,
    ) &&
    days(continuation.text).join() === day[0] &&
    days(reviewed.label).join() === day[0] &&
    /\b(?:accepted|agreed)\b/i.test(reviewed.label) &&
    /\bcall\b/i.test(reviewed.label) &&
    !/\b(?:not (?:agreed|accepted)|unconfirmed|tentative|unclear|rejected|declined)\b/i.test(
      reviewed.label,
    ) &&
    [a, b, continuation].every(
      (t, k) =>
        t.turn_id === proposal + k &&
        context?.finalTurns.includes(t.turn_id) &&
        reviewed.evidence.some(
          (e) => e.turn_id === t.turn_id && e.text === t.text && e.speaker === t.speaker,
        ),
    ) &&
    !source
      .slice(acceptance + 1)
      .some(
        (t) =>
          days(t.text).some((d) => d !== day[0]) ||
          /\b(?:cancel|reschedule|instead|actually|don't call|do not call|not (?:going to|here))\b/i.test(
            t.text,
          ),
      )
  )
    additional.add(continuation.turn_id);
  additional.delete(start);
  additional.delete(acceptance);
  const ids = [start, acceptance, ...additional];
  const latest = Math.max(...ids);
  if (latest - Math.min(...ids) > 32 && additional.size) return null;
  if (slot.length === 1) {
    const at = slot[0];
    const found = ids.flatMap((i) => clocks(source[i].text));
    if (!found.some((v) => sameSlot(at, v)) || (/[ap]m$/.test(at) && !found.includes(at)))
      return null;
  }
  return { proposal: start, supporting: [...additional].sort((x, y) => x - y) };
}
