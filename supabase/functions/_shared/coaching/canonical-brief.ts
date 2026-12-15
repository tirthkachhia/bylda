import type { Evidence } from "./behavior-intelligence.ts";
import { isBuyerRefusal, respectRefusal } from "./refusal.ts";
import type { RepReport } from "./report-contract.ts";
const behaviors = {
  discovery: ["Asks about needs", "What would you most like to change about the current process?"],
  clarification: ["Clarifies before answering", "Which part of that concerns you most?"],
  listening: ["Checks understanding", "Let me check that I understood. Is that the main issue?"],
  "next-step": ["Confirms next step", "If that works for you, who will do what, and when?"],
};
export type BriefFinding = {
  id: string;
  call_id: string;
  run_id: string;
  behavior_key: keyof typeof behaviors;
  observed: boolean;
  anchor: number;
  evidence: { rep: Evidence[]; context: Evidence[]; buyer: Evidence[] };
};
const citation = (item: BriefFinding) => {
  const turn = item.evidence.rep[0];
  return {
    call_id: item.call_id,
    exchange_index: -1,
    at:
      turn.start_s == null
        ? "Time unavailable"
        : Math.floor(turn.start_s / 60) +
          ":" +
          String(Math.floor(turn.start_s % 60)).padStart(2, "0"),
    start_s: turn.start_s,
    canonical_source: { run_id: item.run_id, turn_id: turn.turn_id, event_id: item.id },
    rep_text: turn.text,
    customer_text: item.evidence.buyer[0]?.text ?? null,
    why_it_matters: null,
    what_to_say_instead: null,
  };
};
// Derive the brief directly from reviewed IDs. No generated quotes or inferred outcomes.
export function buildCanonicalBrief(items: BriefFinding[], lastFocus?: string): RepReport | null {
  const groups = (Object.keys(behaviors) as Array<keyof typeof behaviors>).map((key) => {
    const chances = items.filter((i) => i.behavior_key === key && i.evidence.rep.length);
    const done = chances.filter((i) => i.observed);
    const missed = chances.filter((i) => !i.observed);
    const calls = new Set(chances.map((i) => i.call_id)).size;
    return {
      key,
      chances,
      done,
      missed,
      calls,
      adequate: chances.length >= 15 && calls >= 3,
      label: behaviors[key][0],
      count: done.length + " of " + chances.length + " chances",
    };
  });
  const ranked = groups
    .filter((g) => g.chances.length)
    .sort(
      (a, b) =>
        Number(b.adequate) - Number(a.adequate) ||
        a.done.length / a.chances.length - b.done.length / b.chances.length ||
        b.chances.length - a.chances.length,
    );
  const focus = ranked.find((g) => g.missed.length) ?? ranked[0];
  if (!focus) return null;
  const prior = groups.find((g) => g.key === lastFocus);
  const win = ranked
    .filter((g) => g.done.length)
    .sort((a, b) => b.done.length / b.chances.length - a.done.length / a.chances.length)[0];
  const clips = [...new Map(focus.missed.map((i) => [i.call_id, i])).values()].slice(0, 3);
  const refusal = clips.some((i) =>
    [...i.evidence.context, ...i.evidence.buyer].some(
      (t) => t.speaker === "customer" && isBuyerRefusal(t.text),
    ),
  );
  return {
    headline:
      focus.label + " — done in " + focus.count + (focus.adequate ? "." : " (small sample)."),
    focus_key: focus.key,
    recheck: prior
      ? "Previous focus · " +
        prior.label +
        " — " +
        (prior.chances.length ? prior.count + " this period." : "no recorded chances this period.")
      : undefined,
    strength: win
      ? {
          title: "Keep doing · " + win.label,
          what_happened: "Done in " + win.count + ".",
          cited: [citation(win.done[0])],
        }
      : null,
    patterns: clips.length
      ? [
          {
            title: "Review · " + focus.label,
            what_happened:
              "Missed in " +
              focus.missed.length +
              " of " +
              focus.chances.length +
              " chances. Review these exchanges together.",
            cited: clips.map(citation),
            guideline: null,
            say_instead: "",
          },
        ]
      : [],
    drill: {
      focus: focus.label,
      line_to_practice: refusal ? respectRefusal : behaviors[focus.key][1],
      guideline_code: null,
    },
    since_last: null,
    strip: [],
  };
}
