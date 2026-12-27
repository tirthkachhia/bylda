import type { Evidence } from "./behavior-intelligence.ts";
import type { Brief } from "./progressive-analysis.ts";
import { line } from "./terra-first.ts";
import { isBuyerRefusal } from "./refusal.ts";

export const longCallBudget = 120_000;

// Keep the native transcript intact. Only the coaching request uses the
// contextual window. A citation is always an original ID, never a new offset.
export function decisionWindow(source: Evidence[], brief: Brief, limit = 14_000) {
  const lines = source.map(line);
  const full = lines.join("\n");
  if (full.length <= limit)
    return { text: full, visible: new Set(source.map((t) => t.turn_id)), partial: false };
  const visible = new Set<number>();
  let used = 0;
  const add = (id: number) => {
    if (
      !Number.isSafeInteger(id) ||
      !lines[id] ||
      visible.has(id) ||
      used + lines[id].length + 1 > limit
    )
      return;
    visible.add(id);
    used += lines[id].length + 1;
  };
  const anchors = [...new Set([...brief.final, ...brief.anchors])];
  const last = source.length - 1;
  for (const i of [0, 1, last, last - 1, ...brief.final]) add(i);
  for (const t of source)
    if (t.speaker === "customer" && isBuyerRefusal(t.text) && t.text.trim().length > 5)
      add(t.turn_id);
  // Retrieve late changes before expanding discovery neighborhoods. The
  // words only select context. Neither approval nor payment can be inferred
  // from a match. Preserve both a proposal and the response in the window.
  const closeSignals =
    /\b(?:approv(?:al|ed)|accept(?:ed)?|confirm(?:ed)?|declined|cancel(?:led|ed)?|denied|changed my mind|effective date|first (?:draft|payment)|total (?:cost|price)|per month|a month|bucks|dollars|monthly|can.t afford)\b|[$£€]\s*\d/i;
  const start = Math.floor(source.length * 0.55);
  const late = source
    .slice(start)
    .reverse()
    .filter((t) => closeSignals.test(t.text));
  const reserve = Math.min(Math.floor(limit * 0.27), 4000);
  const before = used;
  for (const t of late) {
    const group = [t.turn_id - 1, t.turn_id, t.turn_id + 1, t.turn_id + 2].filter(
      (i) => lines[i] && !visible.has(i),
    );
    const size = group.reduce((n, i) => n + lines[i].length + 1, 0);
    if (used - before + size > reserve || used + size > limit) continue;
    for (const i of group) add(i);
  }
  for (const i of anchors) add(i);
  for (let d = 2; d < 16; d++) add(last - d);
  for (let d = 1; d <= 3; d++)
    for (const i of anchors) {
      add(i - d);
      add(i + d);
    }
  // Include buyer questions and adjacent replies from regions the extractor
  // did not select. Spread remaining space throughout the call.
  for (const t of source)
    if (t.speaker === "customer" && t.text.includes("?")) {
      add(t.turn_id);
      add(t.turn_id + 1);
    }
  for (let step = 2; step <= source.length * 2; step *= 2)
    for (let n = 1; n < step; n += 2) add(Math.floor((last * n) / step));
  const text = [...visible]
    .sort((a, b) => a - b)
    .map((i) => lines[i])
    .join("\n");
  return { text, visible, partial: visible.size < source.length };
}
