import type { AskSource } from "./ask-evidence.ts";
import { buyerIntent } from "./sales-ontology.ts";
import { sourceTurns, type Evidence } from "./behavior-intelligence.ts";
import { jointLibraryHint } from "./library-guidance.ts";
import { isBuyerRefusal, requestsDoNotCallList } from "./refusal.ts";

export type Review = {
  run_id: string;
  call_id: string;
  behavior_key: string;
  observed: boolean;
  explanation: string;
  evidence: { rep?: Evidence[]; buyer?: Evidence[] };
  coaching_canonical_disputes: { status: string }[];
};
type Run = {
  id: string;
  call_id: string;
  rep_id: string | null;
  kind: "behavior" | "canonical";
  source_snapshot: {
    resolved_turns?: Evidence[];
    structured_turns?: Parameters<typeof sourceTurns>[0];
    transcript_text?: string;
  } | null;
};
export function transcript(run: Run) {
  const snap = run.source_snapshot;
  return run.kind === "canonical" && Array.isArray(snap?.resolved_turns)
    ? snap.resolved_turns
    : sourceTurns(snap?.structured_turns ?? null, snap?.transcript_text ?? "");
}

function lastContactLimit(turns: Evidence[]) {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (
      t.speaker === "customer" &&
      (requestsDoNotCallList(t.text) ||
        (isBuyerRefusal(t.text) &&
          /\b(?:call|email|contact|message|text|texting|calling|contacting|reach out|reaching out|list|unsubscribe|remove my number|leave me alone)s?\b/i.test(
            t.text,
          )))
    )
      return i;
  }
  return -1;
}
export function selectedContactLimit(runs: Run[], sources: AskSource[]) {
  if (!sources.length || sources.some((s) => s.run_id !== sources[0].run_id)) return;
  const run = runs.find((r) => r.id === sources[0].run_id && r.call_id === sources[0].call_id);
  if (!run) return;
  const turns = transcript(run);
  const t = turns[lastContactLimit(turns)];
  if (!t) return;
  return (
    sources.find((s) => s.turn_id === t.turn_id && s.speaker === "customer" && s.text === t.text) ??
    null
  );
}
const topics: Record<string, RegExp> = {
  discovery: /\b(?:discovery|qualif\w*|questions?|needs?|challenges?|workflow|pain)\b/i,
  clarification:
    /\b(?:clarif\w*|concerns?|objections?|resistance|push[ -]?back|blockers?|hesitat\w*)\b/i,
  listening: /\b(?:listen\w*|understand\w*|acknowledg\w*|empathy|reflect\w*)\b/i,
  "next-step":
    /\b(?:next steps?|agreem\w*|agree\w*|book\w*|meet\w*|mtgs?|demos?|next moves?|action items?|commit\w*|clos\w*|follow[ -]?up|end\w*|schedul\w*|callback)\b/i,
};
const generic =
  /^(?:those|exact|exactly|much|many|there|just|also|some|them|each|such|what|which|when|where|that|were|with|from|this|about|could|should|would|there|their|show|these|tell|calls?|customers?|rep|buyers?|them|they|have|does|handled?|says?|said|help|give|more|than|into|next|step|steps|doing|other|example|feedback|please|think|sales|first|practice|work|better|script|coaching|answer|differently)$/;
const words = (q: string) =>
  [
    ...new Set((q.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => !generic.test(w))),
  ].slice(0, 14);
// Search outside the recent window for a concrete topic, not for a generic
// performance question. Pass only literal terms to the permission-bound RPC.
export function archiveTerms(question: string) {
  const common =
    /^(?:find|search|talk\w*|discuss\w*|mention\w*|across|team|every|workspace|last|recent|through|sellers?|agents?|reps?|conversations?|examples?|evidence|performance|anything|review|earlier|older|heard|asked|handling|handled|respond\w*|explain\w*|question\w*|need\w*|most|during|month|week|clients?|prospects?|using|quote|over|before|after|ever|went|wrong|well|version|instead|someone|different|common|follow|something|change|happen\w*)$/;
  return words(question)
    .filter((word) => word.length <= 48 && !common.test(word))
    .slice(0, 6);
}
// Match the buyer side of an exchange before scoring broad skill names.
// A rep speculating about the customer's situation is not a buyer cue.
const situations = [
  {
    question:
      /\b(?:busy|too little time|bad time|no time|couldn['’]t talk|didn['’]t have time|in a meeting|can['’]t talk)\b/i,
    buyer:
      /\b(?:busy|swamped|bad time|in (?:a |another )?meeting|don['’]t have (?:the )?time|can(?:not|['’]t) (?:talk|speak)|on (?:another|a) call|in the middle of)\b/i,
    topic: "the buyer’s availability",
  },
  {
    question:
      /\b(?:existing|current|already (?:have|had|has|use|using|work with|working with|with)) (?:a |an |their |another |a different )?(?:payroll |service )?(?:provider|vendor|company|broker|supplier|system|solution|someone|somebody)\b/i,
    buyer:
      /\b(?:(?:i|we) (?:already |currently |still )?(?:use|have|work with|go through|are (?:with|using))|(?:we|i)['’](?:re|m) (?:already |currently )?(?:with|using)|our (?:current |existing )?(?:provider|vendor|broker|supplier)|already (?:have|use|with))\b/i,
    anchor:
      /\b(?:provider|vendor|broker|supplier|payroll company|service company|service bureau|through (?:our |a |the )?bank|accountant|outside firm|another company)\b/i,
    exclude:
      /\b(?:in[ -]?house|our own|do it ourselves|internal(?:ly)?|don['’]t have|do not have|no longer|not using)\b/i,
    topic: "the buyer’s current setup",
  },
];
const situationFor = (q: string) => situations.find((s) => s.question.test(q));
function matchesSituation(s: (typeof situations)[number], text: string) {
  return s.buyer.test(text) && (!s.anchor || s.anchor.test(text)) && !s.exclude?.test(text);
}
export function exchangeQuestion(q: string) {
  return /\b(?:how (?:did|does) .{1,38} (?:respond|reply|react)|what (?:did|does) .{1,38} (?:ask|say|do) (?:next|when|after|in response)|(?:buyers?|customers?|prospects?|someone) (?:say|said|asked|mention\w*) .{1,90}\bwhat (?:did|does))\b/i.test(
    q,
  );
}

// A correct seller quote alone does not establish the triggering buyer cue.
// Limit this check to factual response questions. Advice has its own review.
export function hasExchangeSupport(question: string, citations: AskSource[]) {
  const situation = situationFor(question);
  if (!situation || !exchangeQuestion(question)) return true;
  return citations.some(
    (b) =>
      b.speaker === "customer" &&
      matchesSituation(situation, b.text) &&
      citations.some(
        (r) =>
          r.call_id === b.call_id &&
          r.run_id === b.run_id &&
          r.speaker === "rep" &&
          r.turn_id > b.turn_id &&
          r.turn_id <= b.turn_id + 5,
      ),
  );
}

export function retrieve(
  question: string,
  runs: Run[],
  feedback: Review[],
  single: boolean,
  opening: boolean,
  priorIds: string[],
  names: Map<string, string>,
  prior: readonly AskSource[] = [],
) {
  const keys = Object.keys(topics).filter((k) => topics[k].test(question));
  const terms = words(question);
  const situation = situationFor(question);
  const exchange = exchangeQuestion(question);
  const topicTerms = exchange
    ? archiveTerms(question).filter(
        (w) => !/^(?:real|already|they|someone|next|their|response)$/.test(w),
      )
    : [];
  // Expand search only. Synonyms are not evidence for a literal quotation,
  // buyer intent, a booking or a price.
  const signals = [
    [
      /\b(?:price|pricing|budget|costs?|expensive)\b/i,
      /(?:\$\s*\d|\b(?:price|pricing|costs?|budget|expensive|afford\w*|fees?|rates?|discount\w*|dollars?)\b)/i,
    ],
    [
      /\b(?:mtgs?|meetings?|demo|next steps?|follow[ -]?up)\b/i,
      /\b(?:meeting|demo|calendar|invite|schedule\w*|book\w*|appointment|call back|send over)\b/i,
    ],
    [
      /\b(?:decision maker|sign off|who decides)\b/i,
      /\b(?:approval|owner|manager|boss|partner|sign off|decides?|decision)\b/i,
    ],
  ]
    .filter(([trigger]) => trigger.test(question))
    .map(([, signal]) => signal);
  const seekMiss =
    /\b(?:miss\w*|weak\w*|improv\w*|coach\w*|better|practice|instead|differently|struggl\w*)\b/i.test(
      question,
    );
  const seekGood = /\b(?:well|strong\w*|best|success\w*|strength\w*)\b/i.test(question);
  const objection = /\b(?:objection\w*|push[ -]?back|blockers?|resistance|concern\w*)\b/i.test(
    question,
  );
  const hit = (text: string) => terms.filter((w) => text.toLowerCase().includes(w)).length;
  const seen = new Set<string>();
  const candidates = [];
  for (const run of runs) {
    if (seen.has(run.call_id)) continue;
    const turns = transcript(run);
    if (!turns.some((t) => t.text?.trim() && t.text.length <= 28000)) continue;
    seen.add(run.call_id);
    // Re-match against the live, authorized run before using any prior turn.
    // An old answer can locate evidence but cannot supply a missing quotation.
    const pinned = prior
      .filter(
        (s) =>
          priorIds.includes(run.id) &&
          s.call_id === run.call_id &&
          s.run_id === run.id &&
          (!s.run_kind || s.run_kind === run.kind) &&
          turns[s.turn_id]?.turn_id === s.turn_id &&
          turns[s.turn_id].speaker === s.speaker &&
          turns[s.turn_id].text === s.text,
      )
      .map((s) => s.turn_id);
    if (prior.length && !pinned.length) continue;
    const hints = [];
    const weights = turns.map((t, i) => {
      const cue = buyerIntent(t);
      return (
        (t.speaker === "customer" && situation && matchesSituation(situation, t.text) ? 30 : 0) +
        (t.speaker === "customer" &&
        turns[i + 1]?.speaker === "rep" &&
        topicTerms.some((w) =>
          t.text
            .toLowerCase()
            .split(/[^\p{L}\p{N}]+/u)
            .includes(w),
        )
          ? 12
          : 0) +
        hit(t.text) * 6 +
        (signals.some((s) => s.test(t.text)) ? 8 : 0) +
        (opening && i < 8 ? 15 : 0) +
        (cue ? (objection ? 14 : 2) : 0) +
        (keys.includes("next-step") && i >= turns.length - 8 ? 7 : 0)
      );
    });
    for (const event of feedback) {
      if (
        run.kind !== "canonical" ||
        event.run_id !== run.id ||
        event.call_id !== run.call_id ||
        !Array.isArray(event.coaching_canonical_disputes) ||
        event.coaching_canonical_disputes.some((d) => d.status !== "upheld") ||
        !Array.isArray(event.evidence?.rep) ||
        !event.evidence.rep.length ||
        !event.explanation?.trim()
      )
        continue;
      const refs = [...event.evidence.rep, ...(event.evidence.buyer ?? [])];
      if (
        !refs.every(
          (t) =>
            turns[t.turn_id]?.turn_id === t.turn_id &&
            turns[t.turn_id].speaker === t.speaker &&
            turns[t.turn_id].text === t.text,
        )
      )
        continue;
      const score =
        (keys.includes(event.behavior_key) ? 14 : keys.length ? 0 : 4) +
        (event.observed ? (seekGood ? 6 : 0) : seekMiss ? 6 : 0) +
        hit(event.explanation) * 3;
      if (!score) continue;
      for (const t of refs) weights[t.turn_id] = Math.max(weights[t.turn_id], score);
      hints.push({ event, refs, score });
    }
    const rank = weights
      .map((score, index) => ({ score, index }))
      .sort((a, b) => b.score - a.score);
    candidates.push({
      run,
      pinned,
      turns,
      hints,
      rank,
      score: rank[0].score + (priorIds.includes(run.id) ? 3 : 0),
    });
  }
  candidates.sort((a, b) => b.score - a.score);
  // Round robin so a prolific rep cannot crowd every other rep out of a team question.
  const grouped = new Map<string, typeof candidates>();
  for (const item of candidates) {
    const key = item.run.rep_id ?? "";
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(item);
  }
  const picked = [];
  for (let i = 0; i < 6; i++)
    for (const group of grouped.values()) if (group[i] && picked.length < 6) picked.push(group[i]);
  const sources: AskSource[] = [];
  const notes = [];
  const profiles = [];
  let remaining = 26000;
  for (const [idx, { run, turns, hints, rank, pinned }] of picked.entries()) {
    const cap = single ? remaining : Math.floor(remaining / (picked.length - idx));
    const full =
      single && turns.length <= 240 && turns.reduce((sum, t) => sum + t.text.length, 0) <= cap;
    const chosen = new Set<number>();
    let used = 0;
    const include = (i: number) => {
      const t = turns[i];
      if (
        !t?.text.trim() ||
        chosen.has(i) ||
        used + t.text.length > cap ||
        (!full && chosen.size >= 24)
      )
        return;
      chosen.add(i);
      used += t.text.length;
    };
    if (full) turns.forEach((_, i) => include(i));
    else {
      // Keep the exact exchange for short follow-ups before filling the
      // existing excerpt budget with matches, opening and closing context.
      for (const i of pinned) include(i);
      const limit = lastContactLimit(turns);
      if (limit >= 0) include(limit);
      for (const i of pinned) {
        include(i + 1);
        include(i - 1);
      }
      if (opening) for (let i = 0; i < 8; i++) include(i);
      for (const { index, score } of rank.slice(0, 4))
        if (score > 0) for (const n of [0, -1, 1, 2, -2]) include(index + n);
      for (let i = turns.length - 6; i < turns.length; i++) include(i);
      for (let i = 0; i < 5; i++) include(i);
    }
    if (!chosen.size) continue;
    remaining -= used;
    const ids = new Map<number, string>();
    for (const i of [...chosen].sort((a, b) => a - b)) {
      const t = turns[i],
        id = String(sources.length + 1);
      ids.set(t.turn_id, id);
      sources.push({
        id,
        call_id: run.call_id,
        run_id: run.id,
        run_kind: run.kind,
        turn_id: t.turn_id,
        speaker: t.speaker,
        text: t.text,
        start_s: t.start_s,
      });
    }
    profiles.push({
      call: profiles.length + 1,
      rep: run.rep_id ? names.get(run.rep_id) : undefined,
    });
    for (const h of hints
      .filter((h) => h.refs.every((t) => ids.has(t.turn_id)))
      .sort((a, b) => b.score - a.score)
      .slice(0, 2))
      notes.push({
        skill: h.event.behavior_key,
        observed: h.event.observed,
        interpretation: h.event.explanation.slice(0, 400),
        source_ids: h.refs.map((t) => ids.get(t.turn_id)!),
      });
  }
  return { sources, notes, profiles };
}

// Only a verified buyer cue from the selected answer can nominate a drill.
// The reviewer receives transcript evidence only, never the coaching hint.
export function followUpLesson(runs: Run[], sources: AskSource[], previous: AskSource[]) {
  const cues = sources.filter(
    (s) =>
      s.run_kind === "canonical" &&
      s.speaker === "customer" &&
      previous.some(
        (p) =>
          p.run_id === s.run_id &&
          p.call_id === s.call_id &&
          p.turn_id === s.turn_id &&
          p.speaker === s.speaker &&
          p.text === s.text,
      ),
  );
  if (cues.length !== 1 || sources.some((s) => s.run_id !== cues[0].run_id)) return;
  const cue = cues[0];
  const run = runs.find(
    (r) => r.id === cue.run_id && r.call_id === cue.call_id && r.kind === "canonical",
  );
  if (!run) return;
  const turns = transcript(run);
  const visible = new Set(
    sources
      .filter((s) => turns[s.turn_id]?.text === s.text && turns[s.turn_id]?.speaker === s.speaker)
      .map((s) => s.turn_id),
  );
  const hint = jointLibraryHint(turns, [cue.turn_id], visible);
  if (hint) return { buyer_source_id: cue.id, practice_tip: hint.move };
}

// If an interpretation cannot be verified, preserve only literal context or a precise coverage gap.
export function evidenceFallback(
  question: string,
  sources: AskSource[],
  notes: ReturnType<typeof retrieve>["notes"],
  opening: boolean,
  authorizedRuns: Run[] = [],
) {
  const n = new Set(sources.map((s) => s.call_id)).size;
  const checked = n === 1 ? "one call" : n + " sampled calls";
  const hot = words(question);
  if (/\b(?:commission|commissions|bonus|payout|quota attainment)\b/i.test(question))
    return {
      answer:
        "I checked " +
        checked +
        ". Call transcripts don’t verify rep earnings. The amount would need a compensation record and a confirmed sale.",
      citations: [],
    };
  const situation = situationFor(question);
  if (situation) {
    // A failed model check may expose the conversation itself, never an
    // inferred commitment or a recommendation. Require contiguous turns.
    const safe = (s: AskSource) =>
      s.text.length <= 320 && !/@|https?:|(?:\d[\s().+-]*){6,}|\[\d+/.test(s.text);
    for (const buyer of sources) {
      if (buyer.speaker !== "customer" || !matchesSituation(situation, buyer.text) || !safe(buyer))
        continue;
      const reply = sources.find(
        (t) =>
          t.call_id === buyer.call_id &&
          t.run_id === buyer.run_id &&
          t.speaker === "rep" &&
          t.turn_id === buyer.turn_id + 1 &&
          safe(t),
      );
      if (!reply) continue;
      const asked = /\bask(?:ed)? next\b/i.test(question);
      const citations = [buyer, reply];
      let limit = "";
      if (asked && !reply.text.includes("?")) {
        limit = " This immediate reply doesn’t contain a question.";
        // Look forward only within the same authorized transcript. Transcription
        // punctuation is imperfect, so describe only what is explicitly marked.
        const run = authorizedRuns.find(
          (r) => r.id === buyer.run_id && r.call_id === buyer.call_id && r.kind === buyer.run_kind,
        );
        const turns = run && transcript(run);
        if (
          turns &&
          turns[buyer.turn_id]?.text === buyer.text &&
          turns[reply.turn_id]?.text === reply.text &&
          turns[buyer.turn_id]?.speaker === "customer" &&
          turns[reply.turn_id]?.speaker === "rep"
        ) {
          for (let i = reply.turn_id + 1; i <= reply.turn_id + 12; i++) {
            const t = turns[i];
            if (!t || t.turn_id !== i || t.speaker === "unknown") break;
            if (t.speaker !== "rep" || !t.text.includes("?")) continue;
            const next: AskSource = {
              ...reply,
              id: String(sources.length + 1),
              turn_id: i,
              text: t.text,
              start_s: t.start_s,
            };
            if (!safe(next)) break;
            const found = sources.find(
              (s) => s.run_id === next.run_id && s.call_id === next.call_id && s.turn_id === i,
            );
            if (found && (found.text !== next.text || found.speaker !== "rep")) break;
            if (!found && sources.some((s) => s.id === next.id)) break;
            const citation = found ?? next;
            limit +=
              "\n\nNext question marked in the transcript — “" +
              citation.text +
              "” [" +
              citation.id +
              "]";
            citations.push(citation);
            break;
          }
        }
      }

      return {
        answer:
          "One exchange about " +
          situation.topic +
          " from " +
          checked +
          ".\n\nBuyer — “" +
          buyer.text +
          "” [" +
          buyer.id +
          "]\n\nRep — “" +
          reply.text +
          "” [" +
          reply.id +
          "]" +
          limit,
        citations,
      };
    }
    return {
      answer:
        "I checked " +
        checked +
        " but couldn’t verify a buyer statement about " +
        situation.topic +
        " followed by a rep reply. Search for the buyer’s wording to narrow it down.",
      citations: [],
    };
  }
  const focus = exchangeQuestion(question)
    ? undefined
    : notes.find((note) => topics[note.skill]?.test(question));
  const match =
    sources.find((s) => focus?.source_ids.includes(s.id) && s.speaker === "rep") ??
    // Avoid quoting a random exchange just because of one common word.
    (hot.length
      ? sources.find((s) =>
          hot.every((w) =>
            s.text
              .toLowerCase()
              .split(/[^\p{L}\p{N}]+/u)
              .includes(w),
          ),
        )
      : undefined) ??
    (opening
      ? sources.find((s) => s.speaker === "rep" && s.turn_id < 6 && s.text.length > 12)
      : undefined);
  if (!match) {
    const missing = hot
      .filter((w) => !sources.some((s) => s.text.toLowerCase().includes(w)))
      .slice(0, 3)
      .join(" ");
    if (missing)
      return {
        answer:
          "I checked " +
          checked +
          ". The selected excerpts don’t mention “" +
          missing +
          "”. I can check a different call or look for another term the customer used.",
        citations: [],
      };
    return {
      answer:
        "I checked " +
        checked +
        " and couldn’t confirm that detail. I can check the buyer’s exact words, the rep’s response, or an agreed next step. Select a call to narrow the search.",
      citations: [],
    };
  }
  const excerpt = sources.filter(
    (s) =>
      s.run_id === match.run_id &&
      Math.abs(s.turn_id - match.turn_id) <= 1 &&
      s.speaker !== "unknown" &&
      !/@|https?:|(?:\d[\s().+-]*){6,}|\[\d+/.test(s.text) &&
      s.text.length <= 320,
  );
  if (!excerpt.includes(match))
    return {
      answer:
        "I checked " +
        checked +
        ". Open the closest exchange to check the wording and speaker before drawing a conclusion. [" +
        match.id +
        "]",
      citations: [match],
    };
  return {
    answer:
      "The closest exchange I found in " +
      checked +
      " was\n\n" +
      excerpt
        .map(
          (s) => (s.speaker === "rep" ? "Rep" : "Customer") + " — “" + s.text + "” [" + s.id + "]",
        )
        .join("\n\n") +
      "\n\nThis exchange alone doesn’t establish the full answer.",
    citations: excerpt,
  };
}
