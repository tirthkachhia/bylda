import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  calls: vi.fn(),
  ask: vi.fn(),
  history: vi.fn(),
  rpc: vi.fn(),
  link: vi.fn(),
  filter: vi.fn().mockReturnThis(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: (table: string) => {
      expect(table).toBe("reps");
      return { select: () => ({ eq: mocks.filter, maybeSingle: mocks.link }) };
    },
  },
}));
vi.mock("@/lib/coaching/calls", () => ({ loadCoachingCallsPage: mocks.calls }));
vi.mock("@/lib/coaching/ask-workspace", () => ({
  askWorkspace: mocks.ask,
  askHistoryQuery: (...args: unknown[]) => ({ queryFn: () => mocks.history(...args) }),
}));
import { createLiveService } from "./live-service";
import { contextScope } from "./ask-scope";
describe("live frontend compatibility", () => {
  beforeEach(() => vi.clearAllMocks());
  it("answers CRM questions from authorized records without transcript inference", async () => {
    const abortSignal = vi.fn().mockResolvedValue({
      data: { admin: false, asOf: "2026-12-01T00:00:00Z", rows: [] },
      error: null,
    });
    mocks.rpc.mockReturnValueOnce({ abortSignal });
    const service = createLiveService("org", "rep", false);
    const result = await service.ask(
      [
        {
          id: "ask",
          role: "user",
          content: "Show sales outcomes",
          scope: "personal",
          evidenceIds: [],
        },
      ],
      "personal",
    );
    expect(mocks.rpc).toHaveBeenCalledWith(
      "coaching_sales_evidence",
      expect.objectContaining({ p_org: "org", p_rep: "rep", p_days: 60 }),
    );
    expect(mocks.ask).not.toHaveBeenCalled();
    expect(result.content).toContain("No confirmed CRM link");
  });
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

  it("uses the same selected representative for Calls history and questions, and clears it for wider views", async () => {
    const own = "00000000-0000-4000-8000-000000000001";
    const peer = "00000000-0000-4000-8000-000000000002";
    mocks.ask.mockResolvedValue({ answer: "Evidence", citations: [] });
    mocks.history.mockResolvedValue([]);
    const service = createLiveService("org", own, true, "manager");
    for (const rep of [peer, own, undefined]) {
      const scope = contextScope("manager", own, "calls", undefined, rep);
      await service.restoreConversation!(scope);
      await service.ask([], scope);
      expect(mocks.history).toHaveBeenLastCalledWith("org", "manager", { kind: "calls" }, rep);
      expect(mocks.ask).toHaveBeenLastCalledWith("org", "", { kind: "calls" }, rep, undefined);
    }
    await service.ask([], "workspace · Last 30 days");
    expect(mocks.ask).toHaveBeenLastCalledWith(
      "org",
      "",
      { kind: "workspace" },
      undefined,
      undefined,
    );
    await service.ask([], contextScope("manager", own, "call", "recording", peer));
    expect(mocks.ask).toHaveBeenLastCalledWith(
      "org",
      "",
      { kind: "call", id: "recording" },
      undefined,
      undefined,
    );
    await expect(service.ask([], "calls:invalid")).rejects.toThrow("valid representative");
    await createLiveService("org", own, false).ask([], "calls:" + peer);
    expect(mocks.ask).toHaveBeenLastCalledWith("org", "", { kind: "personal" }, own, undefined);
  });

  it("preserves a manager's own rep filter in personal Ask and its history", async () => {
    mocks.ask.mockResolvedValue({ answer: "Own evidence", citations: [], sources_searched: 0 });
    mocks.history.mockResolvedValue([]);
    const service = createLiveService("org", "own-rep", true, "user");
    await service.ask([], "personal:own-rep");
    await service.restoreConversation!("personal:own-rep");
    expect(mocks.ask).toHaveBeenCalledWith("org", "", { kind: "personal" }, "own-rep", undefined);
    expect(mocks.history).toHaveBeenCalledWith("org", "user", { kind: "personal" }, "own-rep");
  });

  it("resolves a linked manager's own profile only on demand when the workspace supplies no rep", async () => {
    const service = createLiveService("org", null, true, "manager");
    mocks.ask.mockResolvedValue({ answer: "Answer", citations: [] });
    mocks.history.mockResolvedValue([]);
    await service.ask([], "calls:00000000-0000-4000-8000-000000000002");
    expect(mocks.link).not.toHaveBeenCalled();
    mocks.link.mockResolvedValue({ data: { id: "linked" } });
    await service.ask([], "personal:");
    await service.restoreConversation!("personal:");
    expect(mocks.filter).toHaveBeenCalledWith("organization_id", "org");
    expect(mocks.filter).toHaveBeenCalledWith("user_id", "manager");
    expect(mocks.ask).toHaveBeenLastCalledWith(
      "org",
      "",
      { kind: "personal" },
      "linked",
      undefined,
    );
    expect(mocks.history).toHaveBeenLastCalledWith(
      "org",
      "manager",
      { kind: "personal" },
      "linked",
    );
  });

  it("does not broaden an unlinked manager's personal Ask to the workspace", async () => {
    mocks.link.mockResolvedValue({ data: null });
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

describe("reviewed live action outcomes", () => {
  const action = {
    id: "10000000-0000-4000-8000-000000000001",
    idempotencyKey: "10000000-0000-4000-8000-000000000002",
    kind: "assign-objective" as const,
    status: "review" as const,
    summary: "Reviewed assignment",
    version: 1,
  };
  beforeEach(() => mocks.rpc.mockReset());
  it("reconciles a lost response against the original action and key", async () => {
    mocks.rpc.mockRejectedValueOnce(new Error("Connection lost")).mockResolvedValueOnce({
      data: { ...action, status: "success", version: 2 },
      error: null,
    });
    await expect(createLiveService("org", null, true).execute(action)).resolves.toMatchObject({
      persisted: true,
      value: { id: action.id, status: "success" },
    });
    expect(mocks.rpc.mock.calls.map((x) => x[0])).toEqual([
      "execute_coaching_action",
      "check_coaching_action",
    ]);
    expect(mocks.rpc.mock.calls[1][1]).toEqual({
      p_org: "org",
      p_id: action.id,
      p_key: action.idempotencyKey,
    });
  });
  it("keeps an ambiguous result uncertain without issuing another write", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: null, error: { message: "Network lost" } })
      .mockResolvedValueOnce({ data: null, error: { message: "Status offline" } });
    await expect(createLiveService("org", null, true).execute(action)).rejects.toMatchObject({
      outcome: "uncertain",
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
  it("returns a definite server rejection without claiming persistence", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "40001", message: "Baseline changed; review again" },
    });
    await expect(createLiveService("org", null, true).execute(action)).rejects.toMatchObject({
      outcome: "failed",
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});
