import { describe, expect, it } from "vitest";
import { reportingWindow } from "../../../supabase/functions/_shared/coaching/report-window";
const now = new Date("2026-12-01T20:00:00Z");
describe("immutable report source boundaries", () => {
  it("retains exact rolling instants rather than rounding them to calendar labels", () => {
    const w = reportingWindow(7, undefined, undefined, now);
    expect(w.periodStart.toISOString()).toBe("2026-11-24T20:00:00.000Z");
    expect(w.periodEnd.toISOString()).toBe(now.toISOString());
  });
  it("supports shared explicit boundaries for aligned representative and team publications", () => {
    const w = reportingWindow(30, "2026-11-16T00:00:00Z", "2026-11-23T00:00:00Z", now);
    expect(w.days).toBe(7);
    expect(w.periodStart.toISOString()).toBe("2026-11-16T00:00:00.000Z");
  });
  it.each([
    ["nonsense", undefined, undefined],
    [0, undefined, undefined],
    [366, undefined, undefined],
    [7, "2026-02-31T00:00:00Z", "2026-03-08T00:00:00Z"],
    [7, "2026-11-23T00:00:00Z", "2026-11-16T00:00:00Z"],
    [7, "2026-11-16T00:00:00Z", undefined],
    [7, "2026-11-16T00:00:00Z", "2026-12-02T00:00:00Z"],
  ])("rejects invalid, incomplete or future windows: %j", (days, start, end) => {
    expect(() => reportingWindow(days, start, end, now)).toThrow();
  });
});
