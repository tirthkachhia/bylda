import { expect, it } from "vitest";
import {
  gap,
  salesSchema,
  salesAnswer,
  salesQuestion,
  priorities,
  summarizeSales,
  estimateDays,
  type SaleRow,
  type SalesData,
} from "./sales";
import {
  salesFacts,
  unambiguousLeads,
  snapshotFacts,
} from "../../../supabase/functions/_shared/coaching/sales-facts";
const stamp = "2026-12-16T00:00:00Z";
function sale(i: number, observed = true): SaleRow {
  return {
    id: "call-" + i,
    rep: "rep",
    at: "2026-10-01T12:00:00Z",
    assigned: true,
    timed: true,
    transcribed: true,
    minutes: 10,
    review: "complete",
    period: null,
    flagged: false,
    excluded: false,
    signals: {
      "next-step": { n: 2, yes: observed ? 2 : 0, pending: false, paired: true, stage: "decision" },
    },
    link: null,
    external: null,
    meetingId: null,
    provider: "salesforce",
    sale: i % 3 ? "won" : "lost",
    updated: stamp,
    synced: stamp,
    closeDay: "2026-10-23",
    meeting: i % 4 ? "held" : "cancelled",
  };
}
function data(rows: SaleRow[]): SalesData {
  return salesSchema.parse({ admin: false, asOf: stamp, rows });
}
it("does not classify user-facing pipeline labels or missing dates as won", () => {
  expect(
    salesFacts([
      { Id: "a", IsWon: true, LastModifiedDate: stamp },
      { id: "b", status: "won" },
      { Id: "c", IsWon: false, IsClosed: true, LastModifiedDate: stamp },
    ]).map((x) => x.status),
  ).toEqual(["unknown", "lost"]);
  expect(
    snapshotFacts("salesforce", [
      {
        externalId: "a",
        payload: {
          Id: "a",
          LastModifiedDate: stamp,
          IsWon: true,
          IsClosed: true,
          CloseDate: "2026-12-13",
        },
      },
    ])[0],
  ).toMatchObject({ status: "won", closed: "2026-12-13" });
  expect(
    snapshotFacts("close_io", [
      {
        externalId: "id",
        payload: { id: "id", status_label: "Won", status_type: "active", date_updated: stamp },
      },
    ])[0].status,
  ).toBe("open");
  expect(
    snapshotFacts("gohighlevel", [
      { externalId: "a", payload: { id: "x", status: "won", updatedAt: stamp } },
    ]),
  ).toEqual([]);
  expect(
    snapshotFacts("gohighlevel", [
      { externalId: "a", payload: { id: "a", status: "won", updatedAt: stamp } },
    ])[0].status,
  ).toBe("won");
  const map = unambiguousLeads(
    ["a", "b", "b"].map((id) => ({ id, external_data: { contact_id: "same" } })),
  );
  expect(map.get("same")).toBeNull();
});
it("counts one outcome per index call and rejects duplicate sources", () => {
  expect(() => data([sale(1), sale(1)])).toThrow();
  const d = data([
    sale(1),
    { ...sale(2), excluded: true },
    { ...sale(3), sale: "open" },
    { ...sale(4), sale: "unknown" },
    { ...sale(5), sale: "unlinked", provider: null },
  ]);
  expect(summarizeSales(d)).toMatchObject({
    calls: 4,
    excluded: 1,
    linked: 3,
    won: 1,
    lost: 0,
    open: 1,
    unknown: 1,
  });
  expect(salesAnswer(d, "period")).toContain("Too few closed deals");
  expect(gap({ ...sale(1), transcribed: false })).toBe("Check transcript");
});
it("keeps immature meetings and late or same-day closes outside confirmed results", () => {
  const rows = [
    { ...sale(1), at: "2026-12-15T00:00:00Z" },
    { ...sale(2), closeDay: "2026-10-01" },
    { ...sale(3), closeDay: "2026-11-01" },
    sale(4, false),
  ];
  const s = summarizeSales(data(rows));
  expect(s.meetings.pending).toBe(1);
  expect(s.sales.groups[0]).toMatchObject({ known: 0, unknown: 2 });
  expect(s.sales.ready).toBe(false);
});
it("withholds comparisons across different reps, thin labels, mixed observations and disputes", () => {
  const rows = Array.from({ length: 40 }, (_, i) => sale(i, i < 20));
  const s = summarizeSales(data(rows));
  expect(s.sales.ready).toBe(true);
  expect(s.comparison.comparable).toBe(true);
  expect(s.sales.groups[0].lower).toBe(0.65);
  expect(s.sales.groups[0].upper).toBe(0.65);
  for (const r of rows.slice(0, 6)) {
    r.meeting = "unknown";
    r.closeDay = null;
  }
  const limited = summarizeSales(data(rows));
  expect(limited.sales.ready).toBe(false);
  expect(limited.comparison.comparable).toBe(false);
  expect(limited.comparison.a.upper! - limited.comparison.a.lower!).toBeCloseTo(0.3);
  for (const r of rows.slice(0, 20)) r.rep = "different";
  rows[0].flagged = true;
  rows[1].signals["next-step"].yes = 1;
  rows[2].signals["next-step"].paired = false;
  const unmatched = summarizeSales(data(rows));
  expect(unmatched.sales.pairs).toBe(0);
  expect(unmatched.comparison.excluded).toBe(3);
});
it("weights distinct recent calls and uses review time as a tie breaker", () => {
  const d = data(
    Array.from({ length: 4 }, (_, i) => ({
      ...sale(i, false),
      at: stamp,
      signals: {
        discovery: { n: 6, yes: i === 0 ? 0 : 6, pending: false, paired: true },
        listening: { n: 5, yes: 0, pending: false, paired: true },
      },
    })),
  );
  expect(priorities(d)[0]).toMatchObject({ behavior: "listening", missed: 4, recent: 4 });
  expect(estimateDays(30, 15)).toBe(30);
  expect(estimateDays(0, 15)).toBeNull();
});
it("measures the overlap, excluding unassigned, undated and historical evidence", () => {
  const mixed = data([
    sale(0),
    { ...sale(1), timed: false },
    { ...sale(2), assigned: false },
    { ...sale(3), sale: "open" },
    { ...sale(4), flagged: true },
    sale(5),
  ]);
  mixed.rows[5].signals["next-step"].paired = false;
  expect(summarizeSales(mixed)).toMatchObject({ ready: 1, timed: 5, assigned: 5 });
  expect(gap(mixed.rows[5])).toBe("Recheck evidence");
});
it("routes outcome questions without hijacking assignments", () => {
  expect(salesQuestion("What is the CRM outcome?")).toBe(true);
  expect(salesQuestion("How many deals did we win?")).toBe(true);
  expect(salesQuestion("Schedule a review of lost deals")).toBe(false);
  expect(salesAnswer(data([]), "period")).toContain("No confirmed CRM link");
});

it("checks outcomes for realized revenue and leaves dialogue and actions alone", () => {
  expect(salesQuestion("How much revenue did the team generate?")).toBe(true);
  expect(salesQuestion("What did the buyer say about revenue?")).toBe(false);
  expect(salesQuestion("Send a revenue report")).toBe(false);
});
