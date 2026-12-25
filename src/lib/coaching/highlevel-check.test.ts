import { expect, it } from "vitest";
import { checkHighLevel } from "./highlevel-check";
import roster from "../../../docs/highlevel-example/recorder.json";
import app from "../../../docs/highlevel-example/bylda.json";
import provider from "../../../docs/highlevel-example/gohighlevel.json";

function check(changes: Record<string, unknown> = {}, crmChanges: Record<string, unknown> = {}) {
  return checkHighLevel(
    roster,
    { ...app, rows: [{ ...app.rows[0], ...changes }] },
    { ...provider, rows: [{ ...provider.rows[0], ...crmChanges }] },
  );
}
it("agrees only on the same confirmed version, buyer and original instant", () => {
  const report = check({ at: "2025-03-21T08:00:00-05:00" });
  expect(report).toMatchObject({
    result: "records_agree",
    matched: 1,
    matchedClosed: 1,
    reviewedClosed: 1,
    needsReview: 0,
  });
  for (const value of ["call-1", "deal-1", "rep-1", "sample-location", "buyer-1", "2025-"])
    expect(JSON.stringify(report)).not.toContain(value);
});
it.each([
  [{ at: null }, {}, "wrongOrMissingTime"],
  [{ at: "2025-03-21T13:00:01Z" }, {}, "wrongOrMissingTime"],
  [{ rep: "other" }, {}, "wrongOrMissingRep"],
  [{ buyer: "other" }, {}, "wrongCallBuyer"],
  [{ linked: false }, {}, "invalidLink"],
  [{ deal: "other" }, {}, "invalidLink"],
  [{}, { contactId: "other" }, "wrongCrmBuyer"],
  [{}, { status: "lost" }, "differentStatus"],
  [{}, { updatedAt: "2025-03-29T14:30:00Z" }, "differentOrUnconfirmedVersion"],
  [{}, { updatedAt: "2025-04-08T14:30:00Z" }, "invalidCrmChronology"],
  [{ checkedAt: "2025-03-22T15:00:00Z" }, {}, "differentOrUnconfirmedVersion"],
  [{ checkedAt: null }, {}, "differentOrUnconfirmedVersion"],
  [{}, { lastStatusChangeAt: null }, "invalidCloseTime"],
  [{}, { lastStatusChangeAt: "2025-03-20T16:10:00Z" }, "invalidCloseTime"],
  [{ transition: "2025-03-27T16:11:00Z" }, {}, "invalidCloseTime"],
] as const)("withholds a wrong match %#", (row, crm, issue) => {
  const report = check(row, crm);
  expect(report).toMatchObject({
    matched: 0,
    needsReview: 1,
    result: "investigate",
    issues: { [issue]: 1 },
  });
});
it("preserves the difference between matching a sale and validating a review", () => {
  expect(check({ transcribed: false, reviewed: false })).toMatchObject({
    matchedClosed: 1,
    reviewedClosed: 0,
    needsReview: 1,
    result: "investigate",
    issues: { missingTranscript: 1, reviewUnavailable: 1 },
  });
  expect(check({ status: "open", transition: null }, { status: "open" })).toMatchObject({
    matched: 1,
    matchedClosed: 0,
    result: "no_closed_trace",
  });
});
it("includes missing calls and extra IDs in the audit", () => {
  const report = checkHighLevel(
    roster,
    { ...app, rows: [{ ...app.rows[0], call: "outside" }] },
    { ...provider, rows: [{ ...provider.rows[0], id: "outside" }] },
  );
  expect(report).toMatchObject({
    needsReview: 1,
    extraCalls: 1,
    extraDeals: 1,
    issues: { missingCall: 1, missingCrmResult: 1 },
  });
});
it("quarantines duplicate IDs within and across feeds", () => {
  const twice = (x: typeof app) => ({ ...x, rows: x.rows.concat(x.rows) });
  expect(checkHighLevel(roster, twice(app), provider)).toMatchObject({
    issues: { duplicateCall: 1, duplicateLink: 1 },
  });
  const d = { ...provider, rows: [...provider.rows, ...provider.rows] };
  expect(checkHighLevel(roster, app, d)).toMatchObject({ issues: { duplicateCrmId: 1 } });
  expect(
    checkHighLevel({ ...roster, rows: roster.rows.concat(roster.rows) }, app, provider),
  ).toMatchObject({ matchedClosed: 0, needsReview: 2 });
});
it("refuses raw content, different workspaces, cutoff, location and missing offsets", () => {
  for (const changes of [
    { workspace: "other" },
    { location: "other" },
    { asOf: "2025-04-05T00:00:00Z" },
    { from: "2025-03-01T00:00:00" },
    { transcript: "redacted" },
  ]) {
    expect(() => checkHighLevel(roster, { ...app, ...changes }, provider)).toThrow();
  }
  expect(() => check({}, { locationId: "other" })).toThrow();
  expect(() => checkHighLevel(roster, app, app)).toThrow();
});
