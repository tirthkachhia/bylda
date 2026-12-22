import type { CanonicalObservation } from "./canonical-behaviors.ts";
import type { Evidence } from "./behavior-intelligence.ts";
import type { ParsedTurn } from "./transcript-parse.ts";

export const topics = ["price", "timing", "fit", "trust", "authority", "other", "unknown"] as const;
export type ObjectionTopic = (typeof topics)[number];

export type ObjectionWindow = {
  topic: ObjectionTopic;
  repeatedAt: Evidence | null;
  responseTurn: number | null;
  lastResponseTurn: number | null;
  onsetSeconds: number | null;
  gapSeconds: number | null;
  pauseSeconds: number | null;
  overlap: boolean | null;
  interrupted: boolean | null;
  repSeconds: number | null;
  buyerSeconds: number | null;
};

const seconds = (value: number) => Math.round(value * 1000) / 1000;
function speech(turns: Evidence[]) {
  let end = 0,
    total = 0;
  for (const t of turns) {
    total += Math.max(0, t.end_s! - Math.max(end, t.start_s!));
    end = Math.max(end, t.end_s!);
  }
  return seconds(total);
}

// Use the reviewed cue through the last cited turn of the immediate rep reply.
// Never skip an unattributed speaker or substitute a later answer for that reply.
export function objectionWindow(
  event: CanonicalObservation,
  source: Evidence[],
  raw: ParsedTurn[] | null,
  poorAudio = false,
): ObjectionWindow {
  const result: ObjectionWindow = {
    topic: event.topic ?? "unknown",
    repeatedAt: event.repeatedAt ?? null,
    responseTurn: null,
    lastResponseTurn: null,
    onsetSeconds: null,
    gapSeconds: null,
    pauseSeconds: null,
    overlap: null,
    interrupted: null,
    repSeconds: null,
    buyerSeconds: null,
  };
  const anchor = event.anchor;
  if (
    event.key !== "clarification" ||
    source[anchor]?.speaker !== "customer" ||
    !event.buyer.some((t) => t.turn_id === anchor)
  )
    return result;
  let first = anchor + 1;
  while (source[first]?.speaker === "customer") first++;
  const cited = new Set(event.rep.map((t) => t.turn_id));
  if (source[first]?.speaker !== "rep" || !cited.has(first)) return result;
  let last = first;
  while (source[last + 1]?.speaker === "rep" && cited.has(last + 1)) last++;
  result.responseTurn = first;
  result.lastResponseTurn = last;
  const window = source.slice(anchor, last + 1);
  if (
    poorAudio ||
    !raw ||
    window.some((t, i) => {
      const r = raw[anchor + i];
      return (
        t.turn_id !== anchor + i ||
        !r ||
        r.speaker !== t.speaker ||
        !t.text.trim() ||
        r.text !== t.text ||
        r.start_s !== t.start_s ||
        r.end_s !== t.end_s ||
        t.start_s === null ||
        t.end_s === null ||
        !Number.isFinite(t.start_s) ||
        !Number.isFinite(t.end_s) ||
        t.start_s < 0 ||
        t.end_s <= t.start_s ||
        (i > 0 && t.start_s < window[i - 1].start_s!)
      );
    })
  )
    return result;
  const buyer = source.slice(anchor, first),
    reply = source.slice(first, last + 1);
  const start = reply[0].start_s!,
    end = Math.max(...buyer.map((t) => t.end_s!));
  const entry = raw[first].rep_entry;
  // Whole-second timestamps cannot establish a subsecond gap at this boundary.
  const fractional = (value: unknown) => typeof value === "string" && /\.\d+$/.test(value);
  const precise = raw[first].start
    ? fractional(raw[first].start) &&
      buyer.some((t) => t.end_s === end && fractional(raw[t.turn_id].end))
    : !Number.isInteger(start) || !Number.isInteger(end);
  const gap = seconds(start - end);
  const flagged = raw[first].overlap || buyer.some((t) => raw[t.turn_id].overlap);
  const simultaneous = buyer.some((t) => t.start_s! <= start && start < t.end_s!);
  result.buyerSeconds = speech(buyer);
  result.repSeconds = speech(reply);
  if (!precise || start <= buyer[0].start_s!) return result;
  if (!raw[anchor].start || fractional(raw[anchor].start))
    result.onsetSeconds = seconds(start - buyer[0].start_s!);
  if (simultaneous && gap < 0) {
    result.overlap = true;
    result.gapSeconds = gap;
    if (
      entry === "interruption" &&
      flagged &&
      start > buyer[buyer.length - 1].start_s! &&
      Math.max(...reply.map((t) => t.end_s!)) > end
    )
      result.interrupted = true;
    else if (entry === "non_interrupting_overlap") result.interrupted = false;
  } else if (
    gap >= 0 &&
    !flagged &&
    entry !== "interruption" &&
    entry !== "non_interrupting_overlap"
  ) {
    result.overlap = false;
    result.gapSeconds = gap;
    result.pauseSeconds = gap;
    if (entry !== "unknown") result.interrupted = false;
  }
  return result;
}
