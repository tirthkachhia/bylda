import { exchangeWeights } from "./exchange-weights.ts";
import type { Evidence } from "./behavior-intelligence.ts";
import { screenedField } from "./sales-context.ts";

const weights: Readonly<Record<string, readonly number[]>> = exchangeWeights.weights;

// A retrieval signal only. A high score cannot approve an observation or prove resistance.
export function rankReply(text: string) {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const keys = new Set([...words, ...words.slice(1).map((w, i) => words[i] + " " + w)]);
  const scores = exchangeWeights.labels.map(() => 0 as number);
  for (const key of keys)
    if (Object.hasOwn(weights, key)) weights[key].forEach((w, i) => (scores[i] += w / 100));
  const peak = Math.max(...scores);
  const share = 1 / scores.reduce((n, v) => n + Math.exp(v - peak), 0);
  return { kind: exchangeWeights.labels[scores.indexOf(peak)], share };
}

export function adjacentReply(source: Evidence[], id: number, offset: 1 | -1) {
  const at = source.findIndex((t) => t.turn_id === id && t.speaker === "rep");
  if (at < 0) return;
  const reply = source[at + offset];
  if (
    !reply ||
    reply.turn_id !== id + offset ||
    reply.speaker !== "customer" ||
    reply.text.length > 550 ||
    !screenedField(reply.text) ||
    /(?:\d[ .()-]*){4}/.test(reply.text)
  )
    return;
  const [first, last] = offset === 1 ? [source[at], reply] : [reply, source[at]];
  if (
    first.end_s !== null &&
    last.start_s !== null &&
    (last.start_s < first.end_s - 2 || last.start_s > first.end_s + 15)
  )
    return;
  return reply;
}
