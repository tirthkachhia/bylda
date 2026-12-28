import { describe, it, expect } from "vitest";
import { createDemoData } from "./fixtures";
import { questionScope, contextScope } from "./ask-scope";
import { saveKnowledgeDraft, reviewKnowledgeDraft } from "./knowledge";
import { buyingSignals, objectionResponses } from "./investigation-fixtures";
describe("recovered canonical frontend contracts", () => {
  it("keeps weekly manager unknowns separate from personal and monthly measurements", () => {
    const data = createDemoData(),
      weekly = data.reports.find((r) => r.id === "manager-2026-11-29")!,
      personal = data.reports.find((r) => r.id === "weekly-jordan-2026-11-29")!,
      monthly = data.reports.find((r) => r.id === "manager-monthly-2026-11")!;
    expect(weekly.calls).toBe(38);
    expect(weekly.available).toBe(true);
    expect(Object.values(weekly.fingerprint).every((v) => v === null)).toBe(true);
    expect(weekly.evidenceIds).toEqual([]);
    expect(personal.fingerprint.clarification?.eligible).toBe(2);
    expect(monthly.calls).toBeNull();
    expect(monthly.period.start).not.toBe(weekly.period.start);
  });
  it("partitions the personal print publication into exactly three ordered chapter groups", () => {
    const report = createDemoData().reports.find((r) => r.scope === "personal")!;
    expect(report.printChapterGroups?.length).toBe(3);
    expect(report.printChapterGroups?.flat()).toEqual(report.chapters.map((c) => c.id));
  });
  it("does not invent unavailable report snapshots", () => {
    const unavailable = createDemoData().reports.filter((r) => !r.available);
    expect(unavailable.map((r) => r.id)).toContain("morgan-weekly-unavailable");
  });
  it.each(["calls", "home", "intelligence", "prospects"])(
    "keeps Ask in the visible rep filter on %s",
    (area) => {
      expect(questionScope(contextScope("manager", "", area, undefined, "selected"), true)).toEqual(
        { kind: "calls", repId: "selected" },
      );
      expect(
        questionScope(contextScope("representative", "own", area, undefined, "selected"), false),
      ).toEqual({ kind: "personal" });
    },
  );
  it("retains contextual call and report scope while preventing representative team scope", () => {
    expect(questionScope(contextScope("manager", "", "call", "call-1"), true)).toEqual({
      kind: "call",
      id: "call-1",
    });
    expect(
      questionScope(contextScope("representative", "rep-1", "report", "report-1"), false),
    ).toEqual({ kind: "report", id: "report-1" });
    expect(questionScope("workspace · Last 30 days", false)).toEqual({ kind: "personal" });
    expect(questionScope("personal:manager · own evidence", true)).toEqual({ kind: "personal" });
  });
  it("keeps published knowledge unchanged until submitted review is approved", () => {
    const object = createDemoData().knowledge.find((k) => k.id === "price-handling")!;
    const original = object.guidance;
    const draft = saveKnowledgeDraft(
      object,
      { ...object.draft!, guidance: "Changed proposed guidance", status: "submitted" },
      4,
    );
    expect(draft.version).toBe(4);
    expect(draft.guidance).toBe(original);
    const published = reviewKnowledgeDraft(draft, "approve", 4);
    expect(published.version).toBe(5);
    expect(published.guidance).toBe("Changed proposed guidance");
    expect(published.history?.at(-1)?.guidance).toBe(original);
    expect(published.draft).toBeUndefined();
  });
  it("rejects stale and unsubmitted knowledge publication", () => {
    const object = createDemoData().knowledge.find((k) => k.id === "price-handling")!;
    expect(() => reviewKnowledgeDraft(object, "approve", 4)).toThrow("submitted");
    expect(() => saveKnowledgeDraft(object, object.draft!, 3)).toThrow("changed");
  });
  it("preserves known versus unavailable outcome denominators", () => {
    for (const signal of buyingSignals) {
      if (signal.nextStep !== null)
        expect(signal.nextStep + signal.noNextStep! + signal.unknown!).toBe(signal.calls);
    }
    for (const response of objectionResponses) {
      expect(response.resolved).toBeLessThanOrEqual(response.known);
      expect(response.known).toBeLessThanOrEqual(response.used);
    }
  });
});
