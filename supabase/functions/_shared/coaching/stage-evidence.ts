import { objectionRank } from "./objection-reply.ts";
import { specificObjection } from "./objection-signals.ts";
import type { Evidence } from "./behavior-intelligence.ts";
import type { Moment, StageId } from "./conversation-review.ts";
import type { correctionCandidates } from "./call-correction.ts";
import { screenedField } from "./sales-context.ts";

type Observation = Parameters<typeof correctionCandidates>[1][number];
export type StageOption = {
  rep: Evidence;
  buyer?: Evidence;
  lead: Evidence[];
  between: Evidence[];
  following: Evidence[];
  rules: string[];
};

const existing =
  /\b(?:already|we (?:have|use|work with)|we.re (?:using|with|happy)|happy with|switch\w*|satisfied|don.t (?:want|need) to change|under contract|locked in)\b/i;
const pressure =
  /\b(?:busy|bad time|meeting|can.t talk|no time|not a good time|call (?:me )?back|on another call|in the middle|running late)\b/i;
const price = /\b(?:budget|expensive|afford|too much|cost|price|money|paying|cheaper)\b/i;
const pitch =
  /\b(?:we (?:offer|do|help|provide|handle|can|work|specialize)|what we|our (?:platform|company|service|software|system|team)|helps? you|simplif\w*|save|benefits|coverage|solution|automate|features|policy|plans?|options?|payroll|insurance|services?|products?|timekeeping|software)\b/i;
const appointment =
  /\b(?:demo|meeting|walk (?:you )?through|show you|sit down|meet|set up|schedule|appointment|introduce|go over|calendar|zoom|showcase|stop by)\b/i;
const content = (t: Evidence) =>
  t.speaker !== "unknown" &&
  t.text.length <= 1200 &&
  !!screenedField(t.text) &&
  !/(?:\d[ .()-]*){5}/.test(t.text);
// Generic negatives, an existing provider or a mention of money alone do
// not establish buyer resistance. Match the action on the rep side as well.
const salesMove =
  /\b(?:we (?:do|offer|help|provide|handle|can|work|specialize)|our (?:platform|company|service|software|system|team)|benefits|discounts?|rebates?|switch to|upgrade|demo|benchmarking|cheaper|sign today|worth (?:the|it)|price is|payment plan|lower (?:your|the) price)\b/i;
const pushback =
  /\b(?:too (?:much|expensive|high|costly|busy)|over (?:our |my )?budget|can.t afford|cannot afford|hesitant|reluctant|worr\w*|concern\w*|not sure|doubt|unsure|objection|can.t change|don.t (?:want|need)|not (?:going|looking|ready|a fit|comfortable)|already (?:have|use|using|pay|work)|under contract|locked in|happy with (?:our|my|what|them|the)|satisfied with|prefer to (?:stay|keep)|rather (?:stay|keep)|won.t work|wouldn.t work|problem with|issue with|hard to|difficult to|disrupt\w*)\b/i;
const backchannel =
  /^(?:(?:um|uh|oh|yeah|right|sure|okay|ok|i see|i understand|got it|m+h+m+)[.,!?…\s-]*)+$/i;

// A stage gets one audit request. Let the reviewer compare a few distinct,
// complete exchanges instead of committing to the first keyword in the call.
export function stageOptions(
  stage: "objections" | "presentation" | "discovery",
  source: Evidence[],
  grades: Observation[],
  moments: Map<StageId, Moment>,
  disputed: Set<number>,
  stop: number,
): StageOption[] {
  const current = moments.get(stage);
  const reserved = new Set<number>();
  const pitchTurn = moments.get("presentation")?.rep.turn_id;
  for (const [id, m] of moments) {
    if (id === stage) continue;
    for (const t of m.options ?? [m]) reserved.add(t.rep.turn_id);
  }
  const eligible = (t: Evidence) => !disputed.has(t.turn_id) && content(t);
  const end = stop < 0 ? source.length : stop;
  const options: { option: StageOption; score: number; precise: boolean }[] = [];
  const clear = new Set<number>(),
    missed = new Set<string>(),
    anchors = new Set<number>();
  const gap = new Set<number>(),
    asked = new Set<number>();
  for (const g of grades) {
    if (g.coaching_canonical_disputes.some((d) => d.status !== "upheld")) continue;
    if (g.behavior_key === "discovery") {
      for (const r of g.evidence.rep) (g.observed ? asked : gap).add(r.turn_id);
    }
    if (!["premature", "clarification"].includes(g.behavior_key)) continue;
    const miss = g.behavior_key === "premature" ? g.observed : !g.observed;
    for (const b of g.evidence.buyer) {
      if (!miss) {
        if (g.evidence.rep.some((r) => r.turn_id > b.turn_id)) clear.add(b.turn_id);
        continue;
      }
      if (g.anchor === b.turn_id) anchors.add(b.turn_id);
      for (const r of g.evidence.rep) missed.add(b.turn_id + ":" + r.turn_id);
    }
  }
  for (let i = 0; i < end; i++) {
    const rep = source[i];
    if (
      rep.speaker !== "rep" ||
      !eligible(rep) ||
      (reserved.has(rep.turn_id) && stage !== "objections") ||
      rep.text.length < 12 ||
      backchannel.test(rep.text.trim())
    )
      continue;
    const text = rep.text,
      words = text.trim().split(/\s+/).length;
    const primary = current?.rep.turn_id === rep.turn_id;
    const following = source.slice(i + 1, Math.min(end, i + 3));
    const add = (rules: string[], score: number, j = i, precise = false) => {
      const buyer = j < i ? source[j] : undefined;
      const lead = source.slice(Math.max(0, j - 2), j),
        between = source.slice(j + 1, i);
      // Don't drop a conflicting reply to make a claim look stronger.
      if (![...lead, ...between, ...following].every(eligible)) return;
      if (
        buyer &&
        (buyer.turn_id + i - j !== rep.turn_id ||
          (buyer.start_s !== null && rep.start_s !== null && rep.start_s <= buyer.start_s) ||
          (buyer.end_s !== null &&
            rep.start_s !== null &&
            (rep.start_s < buyer.end_s - 2 || rep.start_s > buyer.end_s + 15)))
      )
        return;
      options.push({
        option: { buyer, rep, lead, between, following, rules: [...new Set(rules)] },
        score,
        precise,
      });
    };
    if (stage === "objections") {
      if (words < 5) continue;
      // Screen precise buyer/reply pairs before generic stage allocation.
      // Reuse the same timing, dispute and screening checks as all other options.
      if (
        !reserved.has(rep.turn_id) ||
        rep.turn_id === pitchTurn ||
        rep.turn_id === moments.get("opening")?.rep.turn_id
      ) {
        let found = false;
        for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
          const b = source[j];
          if (!eligible(b)) break;
          if (b.speaker !== "customer") continue;
          if (clear.has(b.turn_id)) break;
          const key = specificObjection(b, rep, source.slice(j + 1, i));
          if (!key) continue;
          const count = options.length;
          add([key], Number(anchors.has(b.turn_id)), j, true);
          found = options.length > count;
          break;
        }
        if (found) continue;
      }
      if (reserved.has(rep.turn_id) && rep.turn_id !== pitchTurn) continue;
      // A short acknowledgment can separate the concern and the real answer.
      // No intervening substantive rep speech or unrelated buyer question.
      for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
        const b = source[j];
        if (!eligible(b)) break;
        if (b.speaker === "rep") {
          if (!backchannel.test(b.text.trim())) break;
          continue;
        }
        if (clear.has(b.turn_id)) break;
        if (backchannel.test(b.text.trim())) continue;
        const linked = missed.has(b.turn_id + ":" + rep.turn_id);
        const incumbent = existing.test(b.text),
          busy = pressure.test(b.text),
          cost = price.test(b.text);
        if (!linked && !busy && !incumbent && !cost) break;
        const concern = pushback.test(b.text);
        const selling = salesMove.test(text) || appointment.test(text);
        const identifying =
          /\b(?:who|which)\b.{0,50}\b(?:contact|in charge|account rep|representative|hearing back|your rep)\b/i.test(
            text,
          );
        if (
          identifying ||
          /\b(?:not happy with|no complaints|don.t have any complaints)\b/i.test(b.text)
        )
          break;
        const unavailable =
          /\b(?:busy|can.t talk|no time|bad time|in (?:a |another )?meeting|not a good time|call (?:me )?back|on another call|in the middle|running late)\b/i.test(
            b.text,
          );
        const rules: string[] = [];
        if (incumbent && linked && salesMove.test(text) && words >= 8 && !asked.has(rep.turn_id))
          rules.push("setupFollowup");
        if (concern && incumbent && selling) rules.push("incumbent");
        if (
          concern &&
          selling &&
          /\b(?:switch\w*|chang(?:e|ing)|transition|move providers)\b/i.test(b.text)
        )
          rules.push("switchingEffort");
        // A busy week is a calendar constraint. Only flag a continued pitch
        // when the buyer cannot talk now and the rep keeps selling.
        const liveConstraint =
          /\b(?:i.m (?:really |very |quite )?busy|busy (?:right )?now|can.t talk|no time (?:right )?now|bad time|in (?:a |another )?meeting|not a good time|on another call|in the middle|running late)\b/i.test(
            b.text,
          );
        const rescheduling =
          /\b(?:next (?:week|month)|week after|week before|another (?:time|day|week)|better time|call (?:you )?back|reschedule|instead|let you go|leave it here|stop here)\b/i.test(
            text,
          );
        if (unavailable && rescheduling) break;
        // Don't lose a graded, explicit objection because the following pitch
        // also happened to match the broader presentation selector.
        if (
          rep.turn_id === pitchTurn &&
          !(
            linked &&
            (liveConstraint ||
              /\b(?:hesitant|worried|reluctant|too expensive|over budget|can't afford|can’t afford|don't want to change)\b/i.test(
                b.text,
              ))
          )
        )
          break;
        if (unavailable && liveConstraint && !rescheduling && pitch.test(text)) rules.push("pause");
        if (cost && concern && selling) rules.push("priceConcern");
        if (concern && appointment.test(text)) rules.push("meetingPush");
        if (concern && linked && selling) rules.push("clarify");
        // A single concrete sequence can otherwise produce five overlapping
        // descriptions. Verify the precise claim, with abstention still allowed.
        if (
          rules.includes("meetingPush") &&
          rules.includes("switchingEffort") &&
          /\b(?:hesitant|worr\w*|reluctant|nervous|disrupt\w*|afraid|concern\w*)\b/i.test(b.text)
        )
          rules.splice(0, rules.length, "changeBeforeMeeting");
        if (rules.length && b.text.trim().split(/\s+/).length >= 2)
          add(
            rules,
            objectionRank(b.text) +
              Number(linked) * 5 +
              Number(anchors.has(b.turn_id)) * 4 +
              Number(incumbent || busy || cost) * 3 +
              Number(words >= 8) * 2 +
              Number(b.text.length >= 20),
            j,
          );
        break;
      }
    } else if (stage === "presentation") {
      if (i < 2 || (!primary && (words < 13 || (!pitch.test(text) && !appointment.test(text)))))
        continue;
      const rules = ["value", "fit"];
      if (words >= 25) rules.push("features");
      if (appointment.test(text)) rules.push("demoJump", "meetingFit");
      if (pitch.test(text)) rules.push("genericPitch");
      if (primary && current) rules.push(current.rule);
      add(
        rules,
        Number(pitch.test(text)) * 4 +
          Number(appointment.test(text)) * 2 +
          Math.min(5, words / 15) +
          Number(primary) * 2,
      );
    } else {
      if (primary && current) {
        const rules = [current.rule];
        if ((text.match(/[?？]/g)?.length ?? 0) > 1) rules.push("stacked");
        add(rules, 3);
      } else if (gap.has(rep.turn_id) && !asked.has(rep.turn_id) && words >= 12 && pitch.test(text))
        add(["needFirst"], 5);
    }
  }
  // Prefer an explicit concern to generic inferences from other exchanges.
  const specific = stage === "objections" && options.some(({ precise }) => precise);
  const best = options
    .filter(({ precise }) => !specific || precise)
    .sort((a, b) => b.score - a.score);
  const result: StageOption[] = [];
  let size = 0;
  for (const { option } of best) {
    const length = JSON.stringify(option).length;
    if (size + length > 7500) continue;
    result.push(option);
    size += length;
    if (result.length === 4) break;
  }
  return result;
}
