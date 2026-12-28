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
  const focus = notes.find((note) => topics[note.skill]?.test(question));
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
