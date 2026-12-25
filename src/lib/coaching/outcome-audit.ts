import { z } from "zod";

// Keep the list of eligible calls separate from Bylda's survivors. Each roster
// entry represents a different opportunity, chosen before inspecting results.
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const time = z.string().datetime({ offset: true });
const state = z.enum(["won", "lost", "open", "abandoned", "unknown"]);
const expected = z.object({ call: id, rep: id, deal: id, at: time }).strict();
const actual = z
  .object({
    call: id,
    rep: id.nullable(),
    deal: id.nullable(),
    review: z.enum(["complete", "excluded", "failed", "pending", "no_transcript"]),
    sale: state,
  })
  .strict();
const truth = z.object({ deal: id, asOf: time, sale: state }).strict();
const auditInput = z
  .object({
    workspace: id,
    asOf: time,
    expected: z.array(expected).min(1),
    imported: z.array(actual),
    independentCRM: z.array(truth),
  })
  .strict();
function unique<T>(list: T[], key: (r: T) => string) {
  const index = new Map<string, T>();
  for (const item of list) {
    const k = key(item);
    if (index.has(k)) throw new Error("Duplicate key in frozen roster or independent CRM snapshot");
    index.set(k, item);
  }
  return index;
}

export function auditOutcomes(input: unknown) {
  const d = auditInput.parse(input);
  const roster = unique(d.expected, (x) => x.call);
  unique(d.expected, (x) => x.deal);
  const crm = unique(d.independentCRM, (x) => x.deal);
  if (
    d.expected.some((x) => Date.parse(x.at) > Date.parse(d.asOf)) ||
    d.independentCRM.some((x) => Date.parse(x.asOf) !== Date.parse(d.asOf))
  )
    throw new Error("Use one observation cutoff for the roster and independent CRM extract");
  const calls = new Map<string, typeof d.imported>();
  const linkedCalls = new Map<string, Set<string>>();
  for (const row of d.imported) {
    const items = calls.get(row.call) ?? [];
    items.push(row);
    calls.set(row.call, items);
    if (row.deal) {
      const ids = linkedCalls.get(row.deal) ?? new Set<string>();
      ids.add(row.call);
      linkedCalls.set(row.deal, ids);
    }
  }
  const rows = d.expected.map((entry) => {
    const items = calls.get(entry.call) ?? [];
    const first = items[0],
      reference = crm.get(entry.deal);
    const monday = new Date(entry.at);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const issue = !first
      ? "missing_call"
      : items.length > 1
        ? "duplicate_call"
        : first.rep !== entry.rep
          ? "owner_mismatch"
          : !first.deal
            ? "missing_link"
            : first.deal !== entry.deal
              ? "wrong_deal"
              : linkedCalls.get(entry.deal)?.size !== 1
                ? "duplicate_link"
                : !reference || reference.sale === "unknown"
                  ? "missing_reference"
                  : first.sale === "unknown"
                    ? "unknown_status"
                    : first.sale !== reference.sale
                      ? "status_mismatch"
                      : null;
    return {
      call: entry.call,
      week: monday.toISOString().slice(0, 10),
      rep: entry.rep,
      issue,
      review: items.length === 1 ? first.review : null,
      verified: issue ? null : reference!.sale,
      reference: reference?.sale ?? "unknown",
    };
  });
  function summarize(batch: typeof rows) {
    const count = (test: (row: (typeof rows)[number]) => boolean) => batch.filter(test).length;
    return {
      expected: batch.length,
      imported: count((r) => r.issue !== "missing_call"),
      reviewed: count((r) => r.review === "complete"),
      verified: count((r) => r.issue === null),
      usable: count((r) => !r.issue && r.review === "complete"),
      crmWon: count((r) => r.reference === "won"),
      verifiedWon: count((r) => r.verified === "won"),
      needsAttention: count((r) => !!r.issue || r.review !== "complete"),
    };
  }
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const k = row.rep + "|" + row.week;
    const group = groups.get(k) ?? [];
    group.push(row);
    groups.set(k, group);
  }
  return {
    workspace: d.workspace,
    asOf: d.asOf,
    totals: summarize(rows),
    byRepWeek: [...groups.values()].map((g) => ({
      rep: g[0].rep,
      week: g[0].week,
      ...summarize(g),
    })),
    extraCalls: [...calls.keys()].filter((k) => !roster.has(k)),
    investigate: rows
      .filter((r) => r.issue || r.review !== "complete")
      .map(({ call, issue, review }) => ({ call, issue, review })),
  };
}
