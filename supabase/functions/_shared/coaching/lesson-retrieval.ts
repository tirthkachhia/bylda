import type { Evidence } from "./behavior-intelligence.ts";
import { matchLibrary } from "./library-guidance.ts";
import { blocksLesson, normalizeCue } from "./guidance-boundaries.ts";
import { libraryEntries } from "./sales-library-data.ts";
import { methods, selectMethod } from "./sales-methods.ts";
import { screenedField } from "./sales-context.ts";

// Rank only exercises the existing catalog and safety checks authorize.
// The general call reviewer, practice writer and saved grades never read a topic prediction.
const drills = libraryEntries.filter((entry) => entry.audience === "rep");
const methodIndex = new Map(methods.map((method) => [method.id, method]));
const closure =
  /\b(?:that (?:answers|covers|resolves|settles) (?:it|that|everything|my question)|that clears (?:it|things) up|we(?:'re| are) all set|(?:have|got) (?:everything|all) (?:we|i) need|no (?:further|more|other) questions|no longer works?|forget (?:that|the|it)|(?:actually|instead)[, ]|change of plans|(?:resolved|sorted|settled|approved|signed off|finished|completed|cancell?ed|withdrawn|retracted|declined)\b|(?:is|are) (?:now )?(?:done|fine|acceptable|reasonable|no longer|not an? issue))\b/i;

// A candidate must describe an open need in the buyer's own words. Group
// exclusions by situation so unrelated vocabulary cannot authorize a match.
const resolved: Readonly<Record<string, RegExp>> = {
  "acq-proof-fit": /\b(?:received|read|saw|watched|reviewed|answered|enough proof|already seen)\b/i,
  "acq-price-comparison": /\b(?:wrong|false|not higher|not cheaper|never cheaper|misquoted)\b/i,
  "pro-compare":
    /\b(?:settled|agreed (?:on|to)|happy with|looks? good|forget (?:about )?(?:the )?(?:price|cost))\b/i,
  "pro-calendar-handoff":
    /\b(?:maybe|tentative\w*|possibly|might|unavailable|(?:won't|wouldn't|can't|cannot|not|doesn't) (?:be |make |work|confirm|do|available)|if (?:i|we) can)\b/i,
  "pro-relay":
    /\b(?:can't|cannot|won't|unable to|not allowed to|already did|already sent|already passed)\b/i,
  "pro-workflow": /\b(?:not asking|no longer|used to|forwarded|never used|don't use|do not use)\b/i,
  "pro-support-priority": /\b(?:used to|no longer|not an? (?:issue|priority)|(?:is|was) fine)\b/i,
  "pro-accountant-relay":
    /\b(?:already (?:spoke|talked)|doesn't|does not|no longer|not responsible)\b/i,
  "pro-evaluate": /\b(?:approved|finished|completed|already|signed off|joined|on board with)\b/i,
  "pro-contract-review-step": /\b(?:finished|completed|done|signed off|already reviewed)\b/i,
  "decision-simplify": /\b(?:chose|chosen|picked|settled on|made (?:my|our) decision)\b/i,
  "pro-opening": /\b(?:already|understand|explained|told me)\b/i,
  "acq-origin-check": /\b(?:already|(?:i|we) know|asked (?:me|us)|told me)\b/i,
};
// Shadowing a specific objection with a generic lesson is also an error.
// If the speaker retracts a comparison, neither price lesson can use it.
const retractedComparison =
  /\b(?:comparison|quote|price|figure|amount|estimate) (?:is|was|looks) (?:wrong|inaccurate|invalid|incorrect|outdated)\b/i;

// The main stage classifier is intentionally conservative. These alternate
// method cues apply only to catalog drills that independently match the same
// buyer turn. They do not change the practice, stage, or manager preferences.
const additional: Readonly<Partial<Record<string, RegExp>>> = {
  purpose: /\bhow did you get (?:my|our) number\b/i,
  budget: /\b(?:competitor quoted|quoted (?:me|us) (?:less|lower))\b/i,
  reflect:
    /\b(?:what worries (?:me|us)|(?:i'm|we're) concerned about|can't decide between|torn between)\b/i,
  impact: /\b(?:forgot to send|had to redo|rework)\b/i,
};

const notCurrent =
  /\b(?:not (?:an? )?(?:issue|concern|problem)|(?:isn't|wasn't) (?:an? )?(?:issue|concern|problem)|no longer|hypothetically|suppose|what if|imagine if|if (?:we|i|they) (?:missed|had to|were to)|not asking (?:for|about)|just an example)\b/i;
const priority =
  /\b(?:matters? (?:more|most)|(?:real|main|biggest|only|actual) (?:priority|issue|concern|problem)|what (?:i|we) (?:need|want))\b/i;

// Broader methods can share a turn. A supported specific need should beat a
// passing mention of price. Tied distinct needs are withheld, never resolved
// by catalog insertion order.
const specific = new Set([
  "acq-origin-check",
  "acq-proof-fit",
  "acq-effort",
  "acq-time-to-result",
  "spin-consequence",
  "qualification-decision-path",
  "pro-calendar-handoff",
  "pro-support-priority",
  "pro-accountant-relay",
  "decision-simplify",
]);

// Scoped to rehearsal ranking. The catalog's exclusions and source
// checks apply even when an alternate phrase supplies the positive cue.
const paraphrases: Readonly<Record<string, RegExp>> = {
  "acq-time-to-result":
    /\bhow (?:soon|long) (?:could|can|would|will|does|do)\b[^.!?]{0,52}\b(?:up and running|go live|be operational|start using|see results|be ready to launch)\b/i,
  "acq-effort":
    /\b(?:how much|what) (?:setup|set[ -]up|implementation|migration|onboarding) (?:work|effort|time|training)\b/i,
  "acq-origin-check": /\bwho(?:'s| is) (?:calling|speaking|on the line)\b/i,
  "pro-opening":
    /\b(?:what (?:this|the) call is (?:about|for)|what is (?:this|the) call (?:about|for)|purpose of (?:this|your|the) call)\b/i,
  "pro-impact":
    /\b(?:process|workflow|system|checkout|turnaround|service|processing) (?:is|keeps|has been) (?:getting|becoming) (?:slower|more time[ -]consuming)\b/i,
};

function rankTurn(text: string) {
  // A workload example is not a request to end a call. Preserve all other
  // timing markers and run the refusal checks on the original utterance.
  const selected = selectMethod(
    text.replace(/\b(?:on|during) (?:a |our )?busy (?:days?|shifts?|periods?)\b/gi, " "),
  );
  if (
    (selected && ["permission", "defer", "incumbent"].includes(selected.id)) ||
    notCurrent.test(text) ||
    retractedComparison.test(text)
  )
    return null;
  const options = [];
  for (const original of drills) {
    const alt = paraphrases[original.id];
    const alias = alt?.test(text) ? alt : undefined;
    const drill = alias ? { ...original, cue: alias } : original;
    if (!drill.cue?.test(text) || resolved[drill.id]?.test(text)) continue;
    for (const id of drill.methodIds) {
      if (selected?.id === "relay" && id !== "relay") continue;
      if (selected?.id === "information" && id !== "information" && id !== "handoff") continue;
      const method = methodIndex.get(id);
      if (!method) continue;
      const supplemental = alias ?? additional[id];
      const evidence =
        supplemental && !method.cue.test(text) ? { ...method, cue: supplemental } : method;
      const guide = matchLibrary(evidence, text, [drill]);
      if (!guide) continue;
      const score = drill.specificCue ? 3 : specific.has(drill.id) ? 2 : 1;
      options.push({ score, guide });
      break;
    }
  }
  options.sort((a, b) => b.score - a.score);
  if (!options.length || options[1]?.score === options[0].score) return null;
  return options[0].guide;
}

export function retrieveLesson(
  source: readonly Evidence[],
  anchors: readonly number[],
  visible: ReadonlySet<number>,
) {
  if (!source.length || !anchors.length || !visible.has(source.length - 1)) return null;
  const cited = new Set(anchors);
  let pick: {
    turn: number;
    move: string;
    receipt: NonNullable<ReturnType<typeof matchLibrary>>["receipt"];
  } | null = null;
  for (let i = 0; i < source.length; i++) {
    const buyer = source[i];
    if (buyer.speaker !== "customer") continue;
    const text = normalizeCue(buyer.text);
    if (blocksLesson(text)) return null;
    // A buyer correction can revoke an earlier guide but cannot supply a new
    // one unless cited. Never infer evidence from a masked or seller turn.
    if (
      closure.test(text) ||
      priority.test(text) ||
      notCurrent.test(text) ||
      retractedComparison.test(text)
    )
      pick = null;
    if (!cited.has(i)) continue;
    const reply = source[i + 1];
    if (
      !visible.has(i) ||
      !visible.has(i + 1) ||
      buyer.turn_id !== i ||
      reply?.turn_id !== i + 1 ||
      reply.speaker !== "rep" ||
      /^(?:\[(?:omitted|contact exchange|redacted)\])$/i.test(normalizeCue(reply.text)) ||
      !screenedField(text) ||
      !screenedField(normalizeCue(reply.text))
    )
      continue;
    const guide = rankTurn(text);
    if (guide) pick = { turn: i, move: guide.hint, receipt: guide.receipt };
  }
  return pick;
}

export function retrieveGuide(
  source: readonly Evidence[],
  anchors: readonly number[],
  visible: ReadonlySet<number>,
) {
  const lesson = retrieveLesson(source, anchors, visible);
  return lesson && { turn: lesson.turn, move: lesson.move };
}

// Practice instructions only. These prompts contain no call-specific facts,
// invented quotes, contact details or inferences about the outcome.
const shortDrill: Readonly<Partial<Record<string, string>>> = {
  "acq-time-to-result":
    "Ask what must work first. Separate that milestone from a full rollout before offering dates.",
  "acq-proof-fit":
    "Ask what a fair test would demonstrate in the buyer's situation. Never promise the same result.",
  "acq-effort":
    "Separate elapsed setup time from staff hours. Ask which daily task cannot be interrupted.",
  "acq-price-comparison":
    "Compare the same service scope and billing period before explaining a gap.",
  "acq-origin-check":
    "Separate the reason for calling from how the number was obtained. Leave the buyer a clear exit.",
  "pro-technical-clarification":
    "For integration questions, trace one item between systems. Verify that path before claiming compatibility.",
  "pro-workflow":
    "Ask which step needs to stay the same. Use the reply to identify a concrete acceptance test.",
  "pro-compare":
    "Check which recurring services are included and how often. Never infer the billing period.",
};

export function rankedPracticeGuide(
  source: readonly Evidence[],
  anchors: readonly number[],
  visible: ReadonlySet<number>,
) {
  const lesson = retrieveLesson(source, anchors, visible);
  if (!lesson) return null;
  const { turn, move, receipt } = lesson;
  const tip =
    source.length <= 18 &&
    source.every(
      (t, i) =>
        visible.has(i) &&
        t.turn_id === i &&
        (t.speaker === "rep" || t.speaker === "customer") &&
        screenedField(t.text) &&
        !/\[(?:redacted|omitted|contact exchange)\]/i.test(t.text),
    )
      ? shortDrill[receipt.entryId]
      : undefined;
  return { turn, move, ...(tip ? { tip } : {}) };
}
