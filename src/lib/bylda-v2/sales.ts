import { z } from "zod";
import { core } from "./coaching";
import type { BehaviorKey } from "./types";
const count = z.number().int().nonnegative();
const signal = z
  .object({
    yes: count,
    n: count.positive(),
    pending: z.boolean(),
    paired: z.boolean(),
    stage: z.string().nullable().optional(),
  })
  .refine((x) => x.yes <= x.n);
const stamp = z.string().datetime({ offset: true });
const row = z.object({
  id: z.string().min(1),
  rep: z.string().nullable().optional(),
  at: stamp,
  minutes: count,
  decisions: z
    .array(
      z.object({
        decision: z.string(),
        reason: z.string(),
        minutes: count,
        at: stamp,
        event: z.string(),
      }),
    )
    .optional(),
  assigned: z.boolean(),
  timed: z.boolean(),
  transcribed: z.boolean(),
  excluded: z.boolean(),
  flagged: z.boolean(),
  review: z.string(),
  signals: z.record(z.string(), signal),
  period: z.enum(["baseline", "followUp"]).nullable(),
  link: z.string().nullable(),
  external: z.string().nullable(),
  rescheduled: z.boolean().optional(),
  choices: z
    .object({
      opportunities: z.array(
        z.object({
          provider: z.enum(["salesforce", "gohighlevel", "close_io"]),
          external: z.string(),
        }),
      ),
      meetings: z.array(z.object({ id: z.string(), start: stamp, type: z.string() })),
    })
    .nullish(),
  meetingId: z.string().nullable(),
  provider: z.enum(["salesforce", "gohighlevel", "close_io"]).nullable(),
  updated: stamp.nullable(),
  synced: stamp.nullable(),
  closeDay: z.string().nullable(),
  sale: z.enum(["won", "lost", "open", "abandoned", "unknown", "unlinked", "check"]),
  meeting: z.enum(["held", "no_show", "cancelled", "outside", "pending", "unknown", "unlinked"]),
});
export const salesSchema = z
  .object({ asOf: stamp, admin: z.boolean(), rows: z.array(row) })
  .refine((d) => new Set(d.rows.map((x) => x.id)).size === d.rows.length);
export type SalesData = z.infer<typeof salesSchema>;
export type SaleRow = z.infer<typeof row>;
export const saleLabels = {
  won: "Won",
  lost: "Lost",
  open: "Open",
  abandoned: "Abandoned",
  unknown: "Unknown",
  unlinked: "Unlinked",
  check: "Check link",
};
export const meetingLabels = {
  held: "Held",
  no_show: "No-show",
  cancelled: "Cancelled",
  outside: "Outside 14 days",
  pending: "Pending",
  unknown: "Unconfirmed",
  unlinked: "Unlinked",
};
export const providerLabels = {
  gohighlevel: "GoHighLevel",
  salesforce: "Salesforce",
  close_io: "Close",
};
const day = 86400000;
const linked = (r: SaleRow) =>
  !!r.provider && !!r.updated && !["unlinked", "check"].includes(r.sale);
const eligible = (r: SaleRow) => !r.excluded && r.assigned && r.timed;
const resolved = (r: SaleRow) => ["held", "no_show", "cancelled"].includes(r.meeting);
function meetingStats(rows: SaleRow[], asOf: string) {
  const mature = rows.filter((r) => Date.parse(asOf) - Date.parse(r.at) >= 14 * day);
  const known = mature.filter(resolved);
  const held = known.filter((r) => r.meeting === "held").length;
  return {
    mature: mature.length,
    pending: rows.length - mature.length,
    known: known.length,
    held,
    missing: mature.length - known.length,
    lower: mature.length ? held / mature.length : null,
    upper: mature.length ? (held + mature.length - known.length) / mature.length : null,
  };
}
export function summarizeSales({ rows, asOf }: SalesData, behavior: BehaviorKey = "next-step") {
  const calls = rows.filter((r) => !r.excluded);
  const deals = calls.filter((r) => eligible(r) && linked(r));
  const status = (key: SaleRow["sale"]) => deals.filter((r) => r.sale === key).length;
  const won = status("won"),
    lost = status("lost");
  const side = (observed: boolean) =>
    deals.filter((r) => {
      const s = r.signals[behavior];
      return (
        s &&
        s.paired &&
        !s.pending &&
        !r.flagged &&
        r.review === "complete" &&
        (observed ? s.yes === s.n : s.yes === 0)
      );
    });
  const yes = side(true),
    no = side(false);
  const a = meetingStats(yes, asOf),
    b = meetingStats(no, asOf);
  // A comparison needs enough mature, confirmed meetings in each bucket.
  // Missing outcomes remain in both sensitivity bounds.
  const comparable = [a, b].every((s) => s.known >= 15 && s.known >= 0.8 * s.mature);
  const opportunities = calls.filter((r) => r.signals[behavior]);
  return {
    calls: calls.length,
    excluded: rows.length - calls.length,
    timed: calls.filter((r) => r.timed).length,
    ready: calls.filter(readyForOutcome).length,
    assigned: calls.filter((r) => r.assigned).length,
    transcribed: calls.filter((r) => r.transcribed).length,
    reviewed: calls.filter((r) => r.review === "complete").length,
    eligible: opportunities.length,
    linked: deals.length,
    won,
    lost,
    open: status("open"),
    unknown: status("unknown"),
    abandoned: status("abandoned"),
    closed: won + lost,
    confirmed: deals.filter(resolved).length,
    rescheduled: deals.filter((r) => r.rescheduled).length,
    held: deals.filter((r) => r.meeting === "held").length,
    meetings: meetingStats(deals, asOf),
    sales: matchedSales(yes, no, asOf, behavior),
    comparison: { a, b, comparable, excluded: deals.length - yes.length - no.length },
    corrections: rows.filter((r) => r.flagged || r.sale === "check"),
    knownContacts: opportunities.filter((r) => eligible(r) && linked(r)).length,
  };
}
// Match before looking at outcomes. Equal weights across arms prevent a different
// rep or stage mix from creating a spurious aggregate gap. Ranges are sensitivity
// bounds for missing labels, not statistical confidence intervals.
function matchedSales(yes: SaleRow[], no: SaleRow[], asOf: string, behavior: BehaviorKey) {
  const buckets = new Map<string, [SaleRow[], SaleRow[]]>();
  for (const [side, records] of [yes, no].entries()) {
    for (const r of records) {
      const stage = r.signals[behavior].stage;
      if (!r.rep || !stage || stage === "unknown" || Date.parse(asOf) - Date.parse(r.at) < 31 * day)
        continue;
      const key = JSON.stringify([
        r.rep,
        r.provider,
        stage,
        new Date(r.at).toISOString().slice(0, 7),
      ]);
      const bucket = buckets.get(key) ?? [[], []];
      bucket[side].push(r);
      buckets.set(key, bucket);
    }
  }
  const pairs = [...buckets.values()].filter(([a, b]) => a.length && b.length);
  const groups = [0, 1].map((i) => {
    let won = 0,
      lost = 0,
      total = 0,
      lower = 0,
      upper = 0,
      weight = 0;
    for (const bucket of pairs) {
      const rows = bucket[i],
        w = Math.min(bucket[0].length, bucket[1].length);
      let wins = 0,
        losses = 0;
      for (const r of rows) {
        const days = r.closeDay
          ? (Date.parse(r.closeDay) - Date.parse(new Date(r.at).toISOString().slice(0, 10))) / day
          : NaN;
        if (!(days > 0 && days <= 30)) continue;
        if (r.sale === "won") wins++;
        if (r.sale === "lost") losses++;
      }
      weight += w;
      total += rows.length;
      won += wins;
      lost += losses;
      lower += (w * wins) / rows.length;
      upper += w * (1 - losses / rows.length);
    }
    return {
      won,
      lost,
      known: won + lost,
      unknown: total - won - lost,
      total,
      weight,
      lower: weight ? lower / weight : 0,
      upper: weight ? upper / weight : 1,
    };
  });
  return {
    groups,
    pairs: pairs.length,
    ready: groups.every((g) => g.weight >= 15 && g.known >= 15 && g.known >= 0.8 * g.total),
  };
}
// Equal weight per call. Frequency within a long call never multiplies priority.
export function priorities(data: SalesData) {
  const now = Date.parse(data.asOf);
  return core
    .map((behavior) => {
      const rows = data.rows.filter(
        (x) =>
          eligible(x) &&
          !x.flagged &&
          x.review === "complete" &&
          x.signals[behavior]?.paired &&
          !x.signals[behavior].pending,
      );
      const missed = rows.filter((x) => x.signals[behavior].yes < x.signals[behavior].n);
      const recent = missed.filter((x) => now - Date.parse(x.at) <= 14 * day);
      const minutes = missed.reduce((s, x) => s + x.minutes, 0);
      return {
        behavior,
        calls: rows.length,
        missed: missed.length,
        linked: missed.filter(linked).length,
        recent: recent.length,
        minutes,
        count: rows.reduce((s, x) => s + x.signals[behavior].n, 0),
        score: missed.length + recent.length,
      };
    })
    .filter((r) => r.missed > 0 && r.calls >= 3 && r.count >= 15)
    .sort((a, b) => b.score - a.score || a.minutes - b.minutes);
}
export function estimateDays(baseline: number, target: number) {
  return baseline > 0 && target > 0 ? Math.ceil((60 * target) / baseline) : null;
}
export function readyForOutcome(r: SaleRow) {
  return (
    eligible(r) &&
    r.transcribed &&
    r.review === "complete" &&
    !r.flagged &&
    linked(r) &&
    ["won", "lost"].includes(r.sale) &&
    Object.values(r.signals).some((s) => s.paired && !s.pending)
  );
}
export function gap(r: SaleRow) {
  if (r.excluded) return "Excluded";
  if (!r.assigned) return "Assign rep";
  if (!r.timed) return "Missing call time";
  if (!r.transcribed) return "Check transcript";
  if (r.flagged) return "Review finding";
  if (r.review === "failed") return "Retry analysis";
  if (r.review !== "complete") return "Check analysis";
  if (Object.values(r.signals).some((s) => !s.paired)) return "Recheck evidence";
  if (r.sale === "check") return "Check link";
  if (!linked(r)) return "Link deal";
  if (r.sale === "unknown") return "Check CRM";
  if (!resolved(r)) return "Check meeting";
  return null;
}

export function salesQuestion(q: string) {
  return (
    !/\b(?:assign|send|schedule|publish|create|edit|delete|update|export)\b/i.test(q) &&
    /\b(?:crm (?:result|outcome|status|deal)s?|sales (?:result|outcome)s?|deals? (?:did [\p{L}'-]+(?: [\p{L}'-]+)? )?(?:won|lost|closed|win|lose)|(?:win|won|lose|lost|closed|open) (?:the |this |these |that |any |a )?(?:deals?|sales?|opportunit(?:y|ies))|win rate|meetings? (?:were |actually )?(?:held|happen|take place)|held meetings?|close rate|closed[- ]won|conversion rate|did (?:this|we|it|they) (?:close|convert|win))\b/iu.test(
      q,
    )
  );
}
export function salesAnswer(data: SalesData, scope: "call" | "report" | "period") {
  const s = summarizeSales(data);
  const prefix =
    scope === "report" ? "Report calls" : scope === "call" ? "This call" : "Last 60 days";
  if (!s.linked)
    return (
      prefix + " · No confirmed CRM link. A transcript or rep disposition cannot verify a sale."
    );
  if (scope === "call") {
    const row = data.rows[0];
    return (
      providerLabels[row.provider!] +
      " · " +
      saleLabels[row.sale] +
      ". Meeting within 14 days: " +
      meetingLabels[row.meeting].toLowerCase() +
      ". CRM updated " +
      row.updated!.slice(0, 10) +
      "."
    );
  }
  return (
    prefix +
    " · " +
    s.linked +
    " linked deals across " +
    s.calls +
    " calls. " +
    s.won +
    " won, " +
    s.lost +
    " lost, " +
    s.open +
    " open, " +
    s.abandoned +
    " abandoned and " +
    s.unknown +
    " unknown. " +
    s.held +
    " meetings confirmed held within 14 days. " +
    (s.closed >= 15
      ? "Win rate among won and lost deals only is " + Math.round((s.won / s.closed) * 100) + "%."
      : "Too few closed deals for a rate.")
  );
}
