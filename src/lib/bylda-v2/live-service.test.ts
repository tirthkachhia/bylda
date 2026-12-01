import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ calls: vi.fn(), ask: vi.fn(), history: vi.fn() }));
vi.mock("@/lib/coaching/calls", () => ({ loadCoachingCallsPage: mocks.calls }));
vi.mock("@/lib/coaching/ask-workspace", () => ({
  askWorkspace: mocks.ask,
  askHistoryQuery: (...args: unknown[]) => ({ queryFn: () => mocks.history(...args) }),
}));
import { createLiveService } from "./live-service";
describe("live frontend compatibility", () => {
  beforeEach(() => vi.clearAllMocks());
  it("fails closed without an authorized representative", async () => {
    await expect(createLiveService("org", null, false).load()).rejects.toThrow("Authorized");
    expect(mocks.calls).not.toHaveBeenCalled();
  });
  it("preserves the existing representative-scoped call contract", async () => {
    mocks.calls.mockResolvedValue({ calls: [], total: 0, nextOffset: null });
    const result = await createLiveService("org", "rep", false).load();
    expect(mocks.calls).toHaveBeenCalledWith(
      { organizationId: "org", repId: "rep", since: null },
      0,
    );
    expect(result.findings).toEqual([]);
    expect(result.reports).toEqual([]);
  });
  it("does not replace a failed live load with fixture data", async () => {
    mocks.calls.mockRejectedValue(new Error("source offline"));
    await expect(createLiveService("org", null, true).load()).rejects.toThrow("source offline");
  });
  it("does not claim success for unconnected live writes", async () => {
    const service = createLiveService("org", null, true);
    await expect(
      service.execute({
        id: "a",
        kind: "monitor",
        status: "review",
        summary: "test",
        idempotencyKey: "a",
        version: 1,
      }),
    ).rejects.toThrow("No changes were saved");
  });
  it("keeps production Ask in the personal scope", async () => {
    mocks.ask.mockResolvedValue({
      answer: "Insufficient evidence",
      citations: [],
      sources_searched: 0,
    });
    await createLiveService("org", "rep", false).ask(
      [{ id: "q", role: "user", content: "What changed?", scope: "personal", evidenceIds: [] }],
      "personal",
    );
    expect(mocks.ask).toHaveBeenCalledWith(
      "org",
      "What changed?",
      { kind: "personal" },
      "rep",
      undefined,
    );
  });
});

describe("live source preservation", () => {
  it("preserves source identity and an unknown timestamp in contextual Ask", async () => {
    mocks.ask.mockResolvedValue({
      answer: "A source-backed answer",
      citations: [
        {
          id: "citation",
          call_id: "call",
          run_id: "run",
          turn_id: 4,
          start_s: null,
          speaker: "buyer",
          text: "Exact source text",
        },
      ],
      sources_searched: 1,
    });
    const result = await createLiveService("org", null, true).ask(
      [{ id: "q", role: "user", content: "This moment?", scope: "call:call", evidenceIds: [] }],
      "call:call · authorized workspace",
    );
    expect(mocks.ask).toHaveBeenCalledWith(
      "org",
      "This moment?",
      { kind: "call", id: "call" },
      undefined,
      undefined,
    );
    expect(result.sources?.[0]).toMatchObject({
      conversationId: "call",
      runId: "run",
      turnId: 4,
      seconds: null,
    });
    expect(result.evidenceIds).toEqual(["citation"]);
  });
  it("restores chronological question/answer pairs through the existing user-scoped history client", async () => {
    mocks.history.mockResolvedValue([
      { id: "new", question: "second", answer: "answer2", citations: [], created_at: "2026-12-02" },
      { id: "old", question: "first", answer: "answer1", citations: [], created_at: "2026-12-01" },
    ]);
    const history = await createLiveService("org", "rep", false, "user").restoreConversation!(
      "personal:rep",
    );
    expect(mocks.history).toHaveBeenCalledWith("org", "user", { kind: "personal" }, "rep");
    expect(history.map((m) => m.content)).toEqual(["first", "answer1", "second", "answer2"]);
  });
  it("keeps paginated reads in the same authorized representative scope", async () => {
    mocks.calls.mockResolvedValue({ calls: [], total: 75, nextOffset: null });
    const page = await createLiveService("org", "rep", false).loadMoreCalls!(50);
    expect(mocks.calls).toHaveBeenCalledWith(
      { organizationId: "org", repId: "rep", since: null },
      50,
    );
    expect(page.total).toBe(75);
    expect(page.nextOffset).toBeNull();
  });
});

describe("live integration regressions", () => {
  beforeEach(() => vi.clearAllMocks());

  it("preserves a manager's own rep filter in personal Ask and its history", async () => {
    mocks.ask.mockResolvedValue({ answer: "Own evidence", citations: [], sources_searched: 0 });
    mocks.history.mockResolvedValue([]);
    const service = createLiveService("org", "own-rep", true, "user");
    await service.ask([], "personal:own-rep");
    await service.restoreConversation!("personal:own-rep");
    expect(mocks.ask).toHaveBeenCalledWith("org", "", { kind: "personal" }, "own-rep", undefined);
    expect(mocks.history).toHaveBeenCalledWith("org", "user", { kind: "personal" }, "own-rep");
  });

  it("does not broaden an unlinked manager's personal Ask to the workspace", async () => {
    const service = createLiveService("org", null, true, "user");
    await expect(service.ask([], "personal")).rejects.toThrow("linked personal representative");
    await expect(service.restoreConversation!("personal")).rejects.toThrow(
      "linked personal representative",
    );
    expect(mocks.ask).not.toHaveBeenCalled();
    expect(mocks.history).not.toHaveBeenCalled();
  });

  it("does not start Ask after its workspace has been cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      createLiveService("org", null, true).ask([], "workspace", controller.signal),
    ).rejects.toThrow();
    expect(mocks.ask).not.toHaveBeenCalled();
  });

  it.each([
    ["analysis_failed", true, "failed"],
    ["failed", true, "failed"],
    ["queued", true, "processing"],
    ["transcribing", true, "processing"],
    ["transcribed", true, "processing"],
    ["scoring", true, "processing"],
    ["analyzing", true, "processing"],
    ["analyzed", false, "analyzed"],
    [null, true, "analyzed"],
    [null, false, "unknown"],
    ["future-stage", true, "unknown"],
  ])("maps pipeline stage %s with old insight %s to %s", async (stage, insight, status) => {
    mocks.calls.mockResolvedValue({
      calls: [
        {
          id: "call",
          coaching_stage: stage,
          insight: insight ? { summary: "Old finding" } : null,
          transcript: "Retained transcript",
        },
      ],
      total: 1,
      nextOffset: null,
    });
    const service = createLiveService("org", null, true);
    for (const c of [
      (await service.load()).conversations[0],
      (await service.loadMoreCalls!(50)).conversations[0],
    ]) {
      expect(c.status).toBe(status);
      expect(c.transcriptStatus).toBe("complete");
      if (status !== "analyzed") expect(c.finding).not.toBe("Old finding");
    }
  });
});
