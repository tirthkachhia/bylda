import { describe, expect, it, vi } from "vitest";
import { createDemoService } from "./demo-service";
import { rate, independentPeriods, transitionObjective } from "./objectives";
import { createDemoData, measure } from "./fixtures";
describe("evidence presentation boundaries", () => {
  it("distinguishes a measured zero from an unavailable denominator", () => {
    expect(rate(measure(0, 2))).toBe(0);
    for (const value of [null, measure(0, 0), measure(3, 2), measure(-1, 2), measure(1, NaN)])
      expect(rate(value)).toBeNull();
  });
  it("rejects overlapping comparison periods", () => {
    const data = createDemoData();
    const weekly = data.reports.find((r) => r.scope === "personal")!.fingerprint.clarification!;
    const monthly = data.people[0].fingerprint.clarification!;
    expect(independentPeriods(weekly, monthly)).toBe(false);
    expect(independentPeriods(data.objectives[0].baseline, data.objectives[0].followUp!)).toBe(
      true,
    );
  });
  it("cannot complete an unfinished observation window", () => {
    const objective = createDemoData().objectives[0];
    expect(() => transitionObjective(objective, "review", "2026-12-14")).toThrow();
    expect(() => transitionObjective(objective, "completed", "2026-12-14")).toThrow();
  });
  it("does not bypass the completion sample requirement through dispute review", () => {
    const source = createDemoData().objectives[0];
    const disputed = transitionObjective(source, "disputed", "2026-12-14");
    const reviewed = transitionObjective(disputed, "review", "2026-12-14");
    expect(reviewed.followUp?.eligible).toBe(12);
    expect(() => transitionObjective(reviewed, "completed", "2026-12-14")).toThrow();
    for (const followUp of [null, measure(21, 20)])
      expect(() =>
        transitionObjective({ ...reviewed, followUp }, "completed", "2026-12-14"),
      ).toThrow();
  });
  it("keeps the same objective identity and version across review and completion", () => {
    const source = createDemoData().objectives[0];
    const ready = { ...source, followUp: measure(12, 20) };
    const reviewed = transitionObjective(ready, "review", "2026-12-21");
    const completed = transitionObjective(reviewed, "completed", "2026-12-21");
    expect(completed.id).toBe(source.id);
    expect(completed.version).toBe(source.version + 2);
    expect(completed.history.at(-1)?.status).toBe("completed");
    expect(source.status).toBe("observing");
  });
  it("does not return private peer calls or team reports in representative demonstration mode", async () => {
    const service = createDemoService("representative");
    const data = await service.load();
    expect(data.conversations.every((c) => c.representativeId === "jordan" || c.shared)).toBe(true);
    expect(data.reports.every((r) => r.ownerId === "jordan" && r.scope === "personal")).toBe(true);
    expect(data.people.map((p) => p.id)).toEqual(["jordan"]);
    expect(data.patterns).toEqual([]);
    expect(data.concerns).toEqual([]);
    expect(data.teamFingerprint).toBeNull();
  });
  it("keeps representative Ask responses scoped to personal measurements", async () => {
    const service = createDemoService("representative"),
      message = {
        id: "q",
        role: "user" as const,
        content: "Why is clarification declining?",
        scope: "personal:jordan",
        evidenceIds: [],
      };
    const result = await service.ask([message], message.scope);
    expect(result.content).toContain("2 of 6");
    expect(result.content).not.toContain("8 of 26");
  });
  it("rejects stale objective saves and never claims backend persistence", async () => {
    const service = createDemoService(),
      objective = (await service.load()).objectives[0];
    const next = transitionObjective(objective, "disputed", "2026-12-01");
    const receipt = await service.saveObjective(next, objective.version);
    expect(receipt.persisted).toBe(false);
    await expect(service.saveObjective(next, objective.version)).rejects.toThrow("changed");
  });
  it("requires action review and returns the same receipt on an idempotent retry", async () => {
    const service = createDemoService();
    const action = {
      id: "action",
      kind: "monitor" as const,
      status: "review" as const,
      idempotencyKey: "key",
      summary: "test",
      version: 1,
    };
    await expect(service.execute({ ...action, status: "executing" })).rejects.toThrow("Review");
    const receipt = await service.execute(action);
    expect(receipt.persisted).toBe(false);
    expect((await service.execute(action)).value).toEqual(receipt.value);
  });
  it("honors aborted requests before accessing the demonstration", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(createDemoService().load(controller.signal)).rejects.toThrow();
  });
  it("returns a detached snapshot so presentation cannot mutate service records", async () => {
    const service = createDemoService(),
      first = await service.load();
    first.reports[0].headline = "mutated";
    expect((await service.load()).reports[0].headline).not.toBe("mutated");
  });
});
