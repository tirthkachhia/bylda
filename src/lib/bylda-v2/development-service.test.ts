import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
import { coachingWrite, loadObjectives } from "./development-service";
beforeEach(() => vi.clearAllMocks());
it("freezes the manager's completed sample but keeps later observation and personal projections live", async () => {
  const completed = {
    status: "completed",
    scope: "authorized_cohort",
    followUp: { eligible: 24 },
    result: { followUp: { eligible: 19 } },
  };
  mocks.rpc.mockReturnValueOnce({
    abortSignal: async () => ({
      data: [
        completed,
        { ...completed, status: "monitoring" },
        { ...completed, scope: "personal_projection", result: null },
      ],
    }),
  });
  const rows = await loadObjectives("org", 0, new AbortController().signal);
  expect(rows.map((row) => row.followUp?.eligible)).toEqual([19, 24, 24]);
});
describe("durable write reconciliation", () => {
  it("classifies an explicit database business-rule rejection as failed", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "The planned eligible sample is incomplete" },
    });
    await expect(
      coachingWrite("save_coaching_objective", {}, "org", "rule-rejection"),
    ).rejects.toMatchObject({ outcome: "failed" });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("returns the committed result after a lost response without making another write", async () => {
    const key = "10000000-0000-4000-8000-000000000001",
      args = { p_key: key };
    mocks.rpc
      .mockResolvedValueOnce({ data: null, error: { message: "Connection lost" } })
      .mockResolvedValueOnce({
        data: { status: "success", result: { id: "saved", version: 2 } },
        error: null,
      });
    await expect(coachingWrite("save_coaching_objective", args, "org", key)).resolves.toEqual({
      id: "saved",
      version: 2,
    });
    expect(mocks.rpc.mock.calls.map((x) => x[0])).toEqual([
      "save_coaching_objective",
      "coaching_action_status",
    ]);
  });
  it("checks the original key before any retry while the result is uncertain", async () => {
    const key = "10000000-0000-4000-8000-000000000002",
      args = { p_key: key };
    mocks.rpc
      .mockRejectedValueOnce(new Error("Network disconnected"))
      .mockResolvedValueOnce({ data: null, error: { message: "Status offline" } });
    await expect(coachingWrite("save_coaching_knowledge", args, "org", key)).rejects.toMatchObject({
      outcome: "uncertain",
    });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "Still offline" } });
    await expect(coachingWrite("save_coaching_knowledge", args, "org", key)).rejects.toMatchObject({
      outcome: "uncertain",
    });
    expect(mocks.rpc.mock.calls.filter((x) => x[0] === "save_coaching_knowledge")).toHaveLength(1);
    mocks.rpc.mockResolvedValueOnce({
      data: { status: "success", result: { id: "saved" } },
      error: null,
    });
    await expect(coachingWrite("save_coaching_knowledge", args, "org", key)).resolves.toEqual({
      id: "saved",
    });
    expect(mocks.rpc.mock.calls.filter((x) => x[0] === "save_coaching_knowledge")).toHaveLength(1);
  });
  it("replays the unchanged payload and original key only after a successful empty status check", async () => {
    const key = "10000000-0000-4000-8000-000000000003",
      args = { p_key: key, p_id: "objective", p_version: 1 };
    mocks.rpc
      .mockResolvedValueOnce({ data: null, error: { message: "Lost response" } })
      .mockResolvedValueOnce({ data: null, error: null });
    await expect(coachingWrite("save_coaching_objective", args, "org", key)).rejects.toMatchObject({
      outcome: "uncertain",
    });
    mocks.rpc
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: "objective", version: 2 }, error: null });
    await expect(coachingWrite("save_coaching_objective", args, "org", key)).resolves.toMatchObject(
      { id: "objective", version: 2 },
    );
    const writes = mocks.rpc.mock.calls.filter((x) => x[0] === "save_coaching_objective");
    expect(writes).toEqual([
      ["save_coaching_objective", args],
      ["save_coaching_objective", args],
    ]);
  });
  it("reports a version rejection as a known failure", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "40001", message: "Objective changed" },
    });
    await expect(
      coachingWrite("save_coaching_objective", {}, "org", "10000000-0000-4000-8000-000000000004"),
    ).rejects.toMatchObject({ outcome: "failed", message: "Objective changed" });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});
