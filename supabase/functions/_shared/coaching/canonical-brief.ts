import type { Evidence } from "./behavior-intelligence.ts";
import { isBuyerRefusal, respectRefusal } from "./refusal.ts";
import type { CallReview, RepReport } from "./report-contract.ts";
import { canonicalRules, type CanonicalKey } from "./canonical-behaviors.ts";
import { reportGuidance } from "./report-guidance.ts";
export type BriefFinding = {
  id: string;
  call_id: string;
  run_id: string;
  behavior_key: CanonicalKey;
  opportunity?: string;
  explanation?: string;
  call_occurred_at?: string;
  observed: boolean;
  anchor: number;
  evidence: { rep: Evidence[]; context: Evidence[]; buyer: Evidence[] };
};
const declined = (item: BriefFinding) =>
  [...item.evidence.context, ...item.evidence.buyer].some(
    (t) => t.speaker === "customer" && isBuyerRefusal(t.text),
  );
// A rehearsal line is a suggestion. Only use a topic when the buyer
// raised it in the cited turns. Never turn a refusal into a follow-up.
function practice(item: BriefFinding) {
  if (declined(item)) return respectRefusal;
  const words = item.evidence.buyer
    .map((t) => t.text)
    .join(" ")
    .toLowerCase();
  if (/\b(hospital|grieving|passed away|family emergency)\b/.test(words))
    return "I’m sorry you’re dealing with that. Would you like to stop here?";
  if (/\b(budget|afford|cost|price|expensive|cheaper|fee|premium)\b/.test(words)) {
    if (item.behavior_key === "clarification") return "What about the cost gives you pause?";
    if (item.behavior_key === "discovery")
      return "What would feel manageable for you, if anything?";
    if (item.behavior_key === "listening")
      return "It sounds like cost matters here. What am I missing?";
  }
  if (/\b(not the right time|busy|no time|got to go|have to go)\b/.test(words))
    return "We can stop here. Would you prefer that?";
  if (item.behavior_key === "discovery" && /\b(insurance|coverage|policy)\b/.test(words))
    return "What would you want the coverage to take care of first?";
  return reportGuidance[item.behavior_key].line;
}

const citation = (item: BriefFinding) => {
  const turn = item.evidence.rep[0];
  const buyer = [...item.evidence.buyer].sort((a, b) => a.turn_id - b.turn_id);
  const before = buyer.filter((t) => t.turn_id < turn.turn_id).at(-1);
  const after = buyer.find((t) => t.turn_id > turn.turn_id);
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
    situation: item.opportunity?.trim(),
    buyer_first: !!before,
    buyer_reply: before ? after?.text : undefined,
    reason: item.explanation?.trim(),
    rep_text: turn.text,
    customer_text: (before ?? after)?.text ?? null,
    why_it_matters: null,
    what_to_say_instead: null,
  };
};
// Keep period totals exhaustive and bound the example appendix for large teams.
// Prefer a different exchange from the headline examples when the skill allows.
function reviewCalls(items: BriefFinding[], highlights: BriefFinding[]): CallReview[] {
  const byCall = new Map<string, BriefFinding[]>();
  for (const item of items) {
    if (!item.evidence.rep.length) continue;
    const group = byCall.get(item.call_id) ?? [];
    group.push(item);
    byCall.set(item.call_id, group);
  }
  const featured = new Set(highlights.map((item) => item.id));
  const ids = [...new Set([...highlights.map((item) => item.call_id), ...byCall.keys()])].slice(
    0,
    12,
  );
  return ids.map((call_id) => {
    const rows = byCall.get(call_id)!;
    const skills = canonicalRules.flatMap(({ key, label }) => {
      const chances = rows
        .filter((i) => i.behavior_key === key)
        .sort(
          (a, b) =>
            Number(a.observed) - Number(b.observed) ||
            Number(featured.has(a.id)) - Number(featured.has(b.id)) ||
            a.anchor - b.anchor,
        );
      const example = chances[0];
      if (!example) return [];
      return [
        {
          label,
          observed: chances.filter((i) => i.observed).length,
          eligible: chances.length,
          example_observed: example.observed,
          example: citation(example),
          practice: practice(example),
        },
      ];
    });
    return { call_id, occurred_at: rows[0].call_occurred_at, skills };
  });
}

// Derive the brief directly from reviewed IDs. No generated quotes or inferred outcomes.
export function buildCanonicalBrief(items: BriefFinding[], lastFocus?: string): RepReport | null {
  const groups = canonicalRules.map(({ key, label }) => {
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
      label,
      count:
        done.length +
        " of " +
        chances.length +
        (chances.length === 1 ? " opportunity" : " opportunities"),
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
  // Prefer a successful example of the same skill for a side-by-side review.
  const win = [focus, ...ranked.filter((g) => g !== focus).reverse()]
    .map((group) => ({ group, example: group.done.find((i) => !declined(i)) }))
    .find((w) => w.example);
  // With no misses, show how the same skill was used on two different calls when possible.
  const secondWin =
    !focus.missed.length && win?.example
      ? win.group.done.find((i) => i.call_id !== win.example?.call_id && !declined(i))
      : undefined;
  const missesByCall = new Map(focus.missed.map((i) => [i.call_id, i]));
  const refusalExample = focus.missed.find(declined);
  if (refusalExample) missesByCall.delete(refusalExample.call_id);
  const clips = [...(refusalExample ? [refusalExample] : []), ...missesByCall.values()].slice(0, 3);
  const refusal = !!refusalExample || (!focus.missed.length && !win && focus.done.some(declined));
  const guide = reportGuidance[focus.key];
  const missedCalls = new Set(focus.missed.map((i) => i.call_id)).size;
  const callSpan = (n: number) => (n === 1 ? "one call" : n + " calls");
  const summary = focus.missed.length ? guide.priority : "Keep doing this · " + focus.label;
  const drillFocus = refusal ? "Respect a clear refusal" : summary;
  return {
    headline:
      (refusal
        ? "Respect a clear refusal. " + focus.label + " · "
        : focus.missed.length
          ? guide.priority + ". The rep did this in "
          : guide.win + " in ") +
      focus.count +
      (focus.adequate ? "." : " (small sample)."),
    focus_key: focus.key,
    call_reviews: reviewCalls(items, [
      ...clips,
      ...(win?.example ? [win.example] : []),
      ...(secondWin ? [secondWin] : []),
    ]),
    coverage_note: !groups.find((g) => g.key === "next-step")?.chances.length
      ? "No exchange verified whether both sides agreed on a follow-up. Before judging the close, listen for a specific action and the buyer’s acceptance."
      : undefined,
    measures: groups.map((g) => ({
      key: g.key,
      label: g.label,
      observed: g.done.length,
      eligible: g.chances.length,
      calls: g.calls,
      adequate: g.adequate,
    })),
    recheck: prior
      ? "Previous focus · " +
        prior.label +
        " — " +
        (prior.chances.length ? prior.count + " this period." : "no recorded chances this period.")
      : undefined,
    strength: win?.example
      ? {
          title: "What worked · " + win.group.label,
          what_happened:
            (win.group === focus
              ? ""
              : reportGuidance[win.group.key].win + " in " + win.group.count + ". ") +
            reportGuidance[win.group.key].benefit +
            " " +
            reportGuidance[win.group.key].repeat,
          cited: secondWin ? [citation(win.example), citation(secondWin)] : [citation(win.example)],
        }
      : null,
    patterns: clips.length
      ? [
          {
            title: "Where to focus · " + focus.label,
            what_happened:
              guide.missed +
              " in " +
              focus.missed.length +
              " of " +
              focus.chances.length +
              " eligible " +
              (focus.chances.length === 1 ? "exchange" : "exchanges") +
              " across " +
              callSpan(missedCalls) +
              ".",
            why_it_matters: refusal
              ? "The evidence includes a refusal. A clear no is a reason to stop the pitch."
              : guide.why,
            cited: clips.map(citation),
            guideline: null,
            say_instead: refusal
              ? "When the buyer declines, thank them and close the conversation."
              : guide.action,
          },
        ]
      : [],
    drill: {
      focus: drillFocus,
      line_to_practice: refusal ? respectRefusal : guide.line,
      review_question: refusal
        ? "Where did the buyer decline, and how did the rep close the conversation?"
        : guide.question,
      check: refusal
        ? "On the next 5 clear refusals, count how often the pitch stopped at the first no."
        : guide.check,
      guideline_code: null,
    },
    since_last: null,
    strip: [],
  };
}
