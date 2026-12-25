import { z } from "zod";

// Separate from the production adapter. An agreement on the word "won" alone
// must never count as agreement about which buyer, version or call closed.
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/);
const instant = z
  .string()
  .datetime({ offset: true })
  .refine((t) => Number.isFinite(Date.parse(t)))
  .transform((t) => Date.parse(t));
const status = z.enum(["open", "won", "lost", "abandoned", "unknown"]);
const scope = { workspace: key, location: key, from: instant, until: instant, asOf: instant };
const roster = z
  .object({
    ...scope,
    source: z.literal("recorder"),
    rows: z
      .array(
        z.object({ call: key, at: instant, buyer: key, rep: key, deal: key.nullable() }).strict(),
      )
      .min(1),
  })
  .strict();
const app = z
  .object({
    ...scope,
    source: z.literal("bylda"),
    rows: z.array(
      z
        .object({
          call: key.nullable(),
          at: instant.nullable(),
          rep: key.nullable(),
          buyer: key.nullable(),
          deal: key.nullable(),
          linked: z.boolean(),
          status: status.nullable(),
          updatedAt: instant.nullable(),
          transition: instant.nullable(),
          checkedAt: instant.nullable(),
          transcribed: z.boolean(),
          reviewed: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict();
const provider = z
  .object({
    ...scope,
    source: z.literal("gohighlevel"),
    rows: z.array(
      z
        .object({
          id: key,
          locationId: key,
          contactId: key.nullable(),
          status,
          updatedAt: instant,
          lastStatusChangeAt: instant.nullable(),
        })
        .strict(),
    ),
  })
  .strict();

function group<T>(rows: T[], field: (r: T) => string | null) {
  const index = new Map<string, T[]>();
  for (const row of rows) {
    const id = field(row);
    if (id === null) continue;
    const batch = index.get(id) ?? [];
    batch.push(row);
    index.set(id, batch);
  }
  return index;
}
export function checkHighLevel(recorder: unknown, bylda: unknown, crm: unknown) {
  const r = roster.parse(recorder),
    b = app.parse(bylda),
    c = provider.parse(crm);
  if (
    [b, c].some(
      (s) =>
        s.workspace !== r.workspace ||
        s.location !== r.location ||
        s.asOf !== r.asOf ||
        s.from !== r.from ||
        s.until !== r.until,
    ) ||
    r.from >= r.until ||
    r.until > r.asOf ||
    r.asOf > Date.now() ||
    r.rows.some((row) => row.at < r.from || row.at >= r.until) ||
    c.rows.some((row) => row.locationId !== r.location)
  )
    throw new Error("Mismatched scope or cutoff");
  const calls = group(b.rows, (x) => x.call);
  const expected = group(r.rows, (x) => x.call);
  const expectedDeals = group(r.rows, (x) => x.deal);
  const linked = group(b.rows, (x) => x.deal);
  const deals = group(c.rows, (x) => x.id);
  const issues: Record<string, number> = {};
  const add = (reason: string) => {
    issues[reason] = (issues[reason] ?? 0) + 1;
  };
  let matched = 0,
    matchedClosed = 0,
    reviewedClosed = 0,
    needsReview = 0;
  for (const row of r.rows) {
    const stored = calls.get(row.call);
    const actual = stored?.[0];
    const deal = row.deal ? deals.get(row.deal) : undefined;
    const ref = deal?.[0];
    const problems = new Set<string>();
    if (expected.get(row.call)!.length !== 1 || (stored?.length ?? 0) > 1)
      problems.add("duplicateCall");
    if (!row.deal) problems.add("missingOpportunityId");
    if (
      row.deal &&
      (expectedDeals.get(row.deal)!.length !== 1 || (linked.get(row.deal)?.length ?? 0) > 1)
    )
      problems.add("duplicateLink");
    if (!actual) problems.add("missingCall");
    if (actual) {
      if (actual.rep !== row.rep) problems.add("wrongOrMissingRep");
      if (actual.at !== row.at) problems.add("wrongOrMissingTime");
      if (actual.buyer !== row.buyer) problems.add("wrongCallBuyer");
      if (!actual.linked || actual.deal !== row.deal) problems.add("invalidLink");
    }
    if (!ref || ref.status === "unknown") problems.add("missingCrmResult");
    if (ref) {
      if (deal!.length !== 1) problems.add("duplicateCrmId");
      if (ref.contactId !== row.buyer) problems.add("wrongCrmBuyer");
      if (
        ref.updatedAt > r.asOf ||
        (ref.lastStatusChangeAt !== null && ref.lastStatusChangeAt > ref.updatedAt)
      )
        problems.add("invalidCrmChronology");
      if (actual) {
        if (actual.status !== ref.status) problems.add("differentStatus");
        if (
          actual.updatedAt !== ref.updatedAt ||
          actual.checkedAt === null ||
          actual.checkedAt < ref.updatedAt ||
          actual.checkedAt > r.asOf
        )
          problems.add("differentOrUnconfirmedVersion");
      }
      if (ref.status === "won" || ref.status === "lost") {
        if (
          ref.lastStatusChangeAt === null ||
          ref.lastStatusChangeAt <= row.at ||
          actual?.transition !== ref.lastStatusChangeAt
        )
          problems.add("invalidCloseTime");
      } else if (actual?.transition != null) problems.add("unexpectedCloseTime");
    }
    if (problems.size === 0 && actual && ref) {
      matched++;
      if (ref.status === "won" || ref.status === "lost") {
        matchedClosed++;
        if (actual.transcribed && actual.reviewed) reviewedClosed++;
      }
    }
    if (actual && !actual.transcribed) problems.add("missingTranscript");
    if (actual && !actual.reviewed) problems.add("reviewUnavailable");
    if (problems.size) needsReview++;
    for (const reason of problems) add(reason);
  }
  const extraCalls = b.rows.filter((x) => !x.call || !expected.has(x.call)).length;
  const extraDeals = c.rows.filter((x) => !expectedDeals.has(x.id)).length;
  return {
    expected: r.rows.length,
    matched,
    matchedClosed,
    reviewedClosed,
    needsReview,
    extraCalls,
    extraDeals,
    issues,
    result:
      needsReview || extraCalls || extraDeals
        ? "investigate"
        : reviewedClosed
          ? "records_agree"
          : "no_closed_trace",
  };
}
