import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ calls: vi.fn(), ask: vi.fn() }));
vi.mock("@/lib/coaching/calls", () => ({ loadCoachingCallsPage: mocks.calls }));
vi.mock("@/lib/coaching/ask-workspace", () => ({ askWorkspace: mocks.ask }));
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
