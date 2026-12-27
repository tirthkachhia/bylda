import {
  BEHAVIOR_VERSION,
  DIMENSIONS,
  FAMILIES,
  type BehaviorAnalysis,
  type BehaviorEvent,
  type Dimension,
  type Family,
  type Evidence,
} from "./behavior-intelligence.ts";
import {
  CANONICAL_VERSION,
  canonicalRules,
  type CanonicalKey,
  type CanonicalObservation,
} from "./canonical-behaviors.ts";
import type { StageId, StageReview } from "./conversation-review.ts";
import { isBuyerRefusal } from "./refusal.ts";
import { screenedField } from "./sales-context.ts";

export const SALES_ONTOLOGY_VERSION = "sales-ontology-v1";

// Crosswalks constrain *possible* relations. A shared category alone is never evidence.
export const behaviorFamilies: Record<CanonicalKey, readonly Family[]> = {
  discovery: ["discovery_recommendation"],
  clarification: ["objection_resolution"],
  listening: FAMILIES,
  "next-step": ["commitment_next_step"],
};
const practiceStages: Record<StageId, readonly Family[]> = {
  opening: ["discovery_recommendation"],
  discovery: ["discovery_recommendation"],
  qualification: ["discovery_recommendation"],
  presentation: ["discovery_recommendation"],
  objections: ["objection_resolution"],
  closing: ["commitment_next_step"],
};
type Phase = BehaviorEvent["stage"];
const phases: readonly Phase[] = [
  "discovery",
  "recommendation",
  "decision",
  "application",
  "follow_up",
  "service",
  "unknown",
];

export type BuyerIntent = {
  kind:
    | "stop_contact"
    | "price_request"
    | "price_constraint"
    | "timing_constraint"
    | "preserve_workflow"
    | "existing_coverage"
    | "internal_process"
    | "information_gap";
  turn: number;
};

// These are literal cue candidates for review, not conclusions about sentiment,
// purchase intent, or eligibility. A quoted price and an affordability objection
// are different concepts; neither implies a closed deal.
export function buyerIntent(turn: Evidence): BuyerIntent | null {
  if (turn.speaker !== "customer" || !Number.isSafeInteger(turn.turn_id) || turn.turn_id < 0)
    return null;
  const text = turn.text.toLowerCase().replaceAll("’", "'").trim();
  const cue = (kind: BuyerIntent["kind"]) => ({ kind, turn: turn.turn_id });
  if (isBuyerRefusal(text)) {
    return /\b(?:unsubscribe|take me off|remove (?:my number|me from)|leave me alone|(?:don't|do not|stop) (?:call|contact|email|text|messag|reach)|no more (?:calls|emails|texts))/.test(
      text,
    )
      ? cue("stop_contact")
      : null;
  }
  if (!screenedField(text) || text.length > 1200) return null;
  if (
    /\b(?:we|i) (?:don't|do not|never|won't|wouldn't|didn't) (?:want|need|have|keep|use|do|handle|process|run|prefer|intend|plan|think)\b/.test(
      text,
    )
  )
    return null;
  if (
    /\b(?:what(?:'s| is| would be) (?:the |your )?(?:cost|price|rate)|how much (?:(?:does|will|would|do) [^?.!]{0,40}\b(?:cost|charge|pay))|(?:can|could|would|will) you (?:give|send|tell|get|show|quote) (?:me|us) (?:a |the |your )?(?:price|quote|cost|estimate)|give (?:me|us) (?:a |the )?(?:price|quote))\b/.test(
      text,
    ) ||
    /\bhow much is (?:it|this|that)\s*(?:[?.!]|$)/.test(text)
  )
    return cue("price_request");
  if (
    !/\b(?:not|isn't|wasn't|aren't|never) (?:too |over |out of )/.test(text) &&
    /\b(?:too expensive|costs? too much|(?:over|outside) (?:our|my) budget|(?:we|i) (?:can't|cannot) afford(?! to\b))\b/.test(
      text,
    )
  )
    return cue("price_constraint");
  if (
    /\b(?:(?:today|tomorrow|that time|monday|tuesday|wednesday|thursday|friday|saturday|sunday) (?:won't|doesn't) work|(?:i|we) (?:can't|cannot) (?:meet|talk|make it)|(?:will not|won't) be (?:in(?: (?:the )?(?:office|work)|(?=[,.!?]|$))|available|at work)|bad time (?:to talk|for me)|need to reschedule)\b/.test(
      text,
    )
  )
    return cue("timing_constraint");
  if (
    /\b(?:i|we)(?:'d)? (?:really )?(?:would like to|prefer to|want to|need to|can|could|rather) (?:just )?(?:stay with|keep using|keep (?:our|the|my|this|that|what))\b/.test(
      text,
    )
  )
    return cue("preserve_workflow");
  // Membership alone establishes no coverage. Require the buyer to report a
  // current plan or benefits, without inferring who qualifies or compliance.
  if (
    !/\?|\b(?:if|whether|maybe|no longer|unsure|not sure|don't have|do not have|have no|lack)\b/.test(
      text,
    ) &&
    (/\b(?:i|we) (?:already |currently |do )?(?:have|offer|provide) (?:an? |our |my |the )?(?:individual |employee |company |union )?(?:retirement plans?|pension plans?|401k|401\(k\)|union benefits?)(?!\w)/.test(
      text,
    ) ||
      /\b(?:we're|we are|i'm|i am|(?:everyone|everybody)(?: else)? is|(?:staff|employees|members|workers) are) (?:in a |a |in the )?union\b[^?]{0,80}\b(?:have|has|manage|manages|cover|covers|provide|provides) (?:our|my|their) (?:own )?(?:retirement plans?|pensions?|benefits?)\b/.test(
        text,
      ) ||
      /\b(?:already|currently) have (?:all (?:\w+ )?|their own )?(?:retirement|pension) plans?[,. ]+our (?:whole |entire )?(?:company|team|workforce) does\b(?! not\b)/.test(
        text,
      ))
  )
    return cue("existing_coverage");
  if (
    /\b(?:we|i) (?:currently |already )?(?:do|run|process|handle|manage) (?:it|that|this|everything|payroll|the payroll) (?:in[ -]house|ourselves|myself|internally)\b/.test(
      text,
    )
  )
    return cue("internal_process");
  if (
    /\b(?:i have no idea what|i don't understand|i'm not familiar with|i haven't heard (?:of|about)|what do you mean by)\b/.test(
      text,
    )
  )
    return cue("information_gap");
  return null;
}

type Actors = { rep: number[]; customer: number[] };
type Base = {
  // IDs are local to one immutable, access-checked call snapshot.
  id: string;
  stage: Phase;
  actors: Actors;
  intent: BuyerIntent | null;
};
export type SalesFinding = Base &
  (
    | {
        layer: "canonical";
        concept: CanonicalKey;
        assessment: "observed" | "missed";
        anchor: number;
      }
    | { layer: "event"; concept: Family; assessment: BehaviorEvent["result"]; response: number[] }
    | { layer: "dimension"; concept: Dimension; assessment: "positive" | "mixed" | "concern" }
    | { layer: "stage"; concept: StageId; assessment: "strength" | "correction" }
  );
export type SalesLink = {
  from: string;
  to: string;
  relation: "shared_evidence";
  actors: Actors;
};
const ordered = (turns: readonly Evidence[]) =>
  [...new Set(turns.map((t) => t.turn_id))].sort((a, b) => a - b);

function families(f: SalesFinding): readonly Family[] {
  switch (f.layer) {
    case "canonical":
      return behaviorFamilies[f.concept];
    case "event":
      return [f.concept];
    case "stage":
      return practiceStages[f.concept];
    case "dimension":
      return FAMILIES;
  }
}

function relations(findings: SalesFinding[]) {
  const links: SalesLink[] = [];
  const indexed = new Map<number, SalesFinding[]>();
  for (const f of findings) {
    const candidates = new Set<SalesFinding>();
    for (const turn of [...f.actors.rep, ...f.actors.customer]) {
      const bucket = indexed.get(turn) ?? [];
      for (const previous of bucket) candidates.add(previous);
      bucket.push(f);
      indexed.set(turn, bucket);
    }
    for (const previous of candidates) {
      if (previous.layer === f.layer || !families(previous).some((k) => families(f).includes(k)))
        continue;
      const rep = f.actors.rep.filter((id) => previous.actors.rep.includes(id));
      const customer = f.actors.customer.filter((id) => previous.actors.customer.includes(id));
      // Dimensions can cite one actor. Two exchanges must share the same rep
      // AND buyer evidence; proximity, topic, or the rep alone do not suffice.
      if (
        f.layer !== "dimension" &&
        previous.layer !== "dimension" &&
        (!rep.length || !customer.length)
      )
        continue;
      links.push({
        from: previous.id,
        to: f.id,
        relation: "shared_evidence",
        actors: { rep, customer },
      });
    }
  }
  return links;
}

/**
 * Project independently reviewed, undisputed claims for one authorized snapshot.
 * This adapter cannot replace evidence review or a current access check. Never
 * return model prose, raw quotes, customer identifiers or predicted outcomes.
 */
export function buildSalesOntology(
  source: readonly Evidence[],
  canonical: readonly CanonicalObservation[],
  analysis?: BehaviorAnalysis | null,
  stages: readonly StageReview[] = [],
) {
  const refusal = source.some((t) => t.speaker === "customer" && isBuyerRefusal(t.text));
  const applicable = stages.filter((s) => s.state === "available");
  const dimensions = DIMENSIONS.filter(
    (d) => analysis?.dimensions?.[d] && analysis.dimensions[d].assessment !== "unknown",
  );
  const attempted =
    canonical.length + (analysis?.events.length ?? 0) + dimensions.length + applicable.length;
  const output = (findings: SalesFinding[]) => ({
    version: SALES_ONTOLOGY_VERSION,
    canonicalVersion: CANONICAL_VERSION,
    behaviorVersion: BEHAVIOR_VERSION,
    outcome: "unknown" as const,
    refusal,
    findings,
    links: relations(findings),
    withheld: attempted - findings.length,
  });
  if (!source.length || source.some((t, i) => t.turn_id !== i)) return output([]);
  const current = (rows: Evidence[], speaker?: Evidence["speaker"]) =>
    Array.isArray(rows) &&
    rows.every((t) => {
      const original = source[t?.turn_id];
      return (
        !!original &&
        t.turn_id === original.turn_id &&
        original.text === t.text &&
        !!original.text.trim() &&
        original.speaker === t.speaker &&
        (!speaker || speaker === t.speaker) &&
        original.start_s === t.start_s &&
        original.end_s === t.end_s
      );
    }) &&
    ordered(rows).length === rows.length;
  const accepted: SalesFinding[] = [];
  const exchange = (rep: Evidence[], buyer: Evidence[], phase: string) => {
    const actors = { rep: ordered(rep), customer: ordered(buyer) };
    // Only a cited, immediately preceding buyer cue can guide a rewrite.
    // A later reaction is valuable for review, but unavailable to the rep then.
    const cue = source[actors.rep[0] - 1];
    return {
      stage: phases.find((v) => v === phase) ?? "unknown",
      actors,
      intent: !refusal && cue && actors.customer.includes(cue.turn_id) ? buyerIntent(cue) : null,
    };
  };
  for (const f of canonical) {
    if (
      !canonicalRules.some((r) => r.key === f.key) ||
      typeof f.observed !== "boolean" ||
      !["high", "medium"].includes(f.confidence) ||
      !current(f.rep, "rep") ||
      !f.rep.length ||
      !current(f.buyer, "customer") ||
      !current(f.context) ||
      !f.context.length ||
      ![...f.context, ...f.rep, ...f.buyer].some((t) => t.turn_id === f.anchor)
    )
      continue;
    const base = exchange(f.rep, f.buyer, f.stage);
    if (f.key === "next-step" && !base.actors.customer.some((t) => t > base.actors.rep[0]))
      continue;
    if (
      (f.key === "listening" || f.key === "clarification") &&
      !base.actors.customer.some((t) => t < base.actors.rep.at(-1)!)
    )
      continue;
    accepted.push({
      ...base,
      layer: "canonical",
      id: "canonical:" + f.key + ":" + f.anchor,
      concept: f.key,
      anchor: f.anchor,
      assessment: f.observed ? "observed" : "missed",
    });
  }
  if (
    analysis?.version === BEHAVIOR_VERSION &&
    analysis.coverage?.complete &&
    analysis.coverage.ending_analyzed &&
    analysis.coverage.total_turns === source.length &&
    analysis.coverage.analyzed_turns === source.length
  ) {
    for (const e of analysis.events) {
      if (
        !FAMILIES.includes(e.family) ||
        e.opportunity !== "eligible" ||
        !["high", "medium"].includes(e.confidence) ||
        !["strength", "concern", "mixed"].includes(e.result) ||
        !current(e.rep_evidence, "rep") ||
        !e.rep_evidence.length ||
        !current(e.buyer_evidence, "customer") ||
        !e.buyer_evidence.length ||
        !current(e.context_evidence)
      )
        continue;
      const rep = ordered(e.rep_evidence),
        response = ordered(e.buyer_evidence);
      if (response[0] <= rep.at(-1)! || e.occurrence_key !== e.family + ":" + rep.join(","))
        continue;
      const cues = e.context_evidence.filter((t) => t.speaker === "customer" && t.turn_id < rep[0]);
      accepted.push({
        ...exchange(e.rep_evidence, [...cues, ...e.buyer_evidence], e.stage),
        layer: "event",
        id: "event:" + e.occurrence_key,
        concept: e.family,
        response,
        assessment: e.result,
      });
    }
    for (const d of dimensions) {
      const f = analysis.dimensions[d];
      if (
        f.assessment === "unknown" ||
        (d === "risk_review" && f.assessment === "positive") ||
        !["positive", "mixed", "concern"].includes(f.assessment) ||
        !current(f.evidence)
      )
        continue;
      const rep = ordered(f.evidence.filter((t) => t.speaker === "rep"));
      const customer = ordered(f.evidence.filter((t) => t.speaker === "customer"));
      if (!rep.length && !customer.length) continue;
      if (!rep.length && d !== "buyer_state" && d !== "sales_progression") continue;
      if (!customer.length && (d === "buyer_state" || d === "sales_effectiveness")) continue;
      accepted.push({
        id: "dimension:" + d,
        layer: "dimension",
        concept: d,
        stage: "unknown",
        actors: { rep, customer },
        intent: null,
        assessment: f.assessment,
      });
    }
  }
  for (const { id, correction: c } of applicable) {
    if (
      typeof id !== "string" ||
      !Object.hasOwn(practiceStages, id) ||
      !c ||
      typeof c.strength !== "boolean" ||
      !Number.isSafeInteger(c.rep) ||
      (c.buyer !== null && !Number.isSafeInteger(c.buyer)) ||
      source[c.rep]?.speaker !== "rep" ||
      source[c.rep].start_s !== c.repTime ||
      (c.buyer !== null &&
        (source[c.buyer]?.speaker !== "customer" || source[c.buyer].start_s !== c.buyerTime))
    )
      continue;
    accepted.push({
      ...exchange([source[c.rep]], c.buyer === null ? [] : [source[c.buyer]], "unknown"),
      id: "stage:" + id + ":" + c.rep,
      layer: "stage",
      concept: id,
      assessment: c.strength ? "strength" : "correction",
    });
  }
  // Never select a winner from duplicate or contradictory records.
  const seen = new Set<string>(),
    duplicate = new Set<string>();
  for (const f of accepted) {
    if (seen.has(f.id)) duplicate.add(f.id);
    seen.add(f.id);
  }
  return output(
    accepted.filter((f) => !duplicate.has(f.id)).sort((a, b) => a.id.localeCompare(b.id)),
  );
}
