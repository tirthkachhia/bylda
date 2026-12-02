import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  responses: [] as Array<{ data: unknown; error: unknown }>,
  fields: [] as string[],
  filters: [] as unknown[],
  rpc: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: () => {
      const q = {
        select: (fields: string) => {
          mocks.fields.push(fields);
          return q;
        },
        eq: (key: string, value: unknown) => {
          mocks.filters.push([key, value]);
          return q;
        },
        order: () => q,
        limit: () => q,
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve(mocks.responses.shift()).then(resolve),
      };
      return q;
    },
  },
}));
vi.mock("@/lib/invokeEdge", () => ({ invokeEdge: vi.fn() }));
import { askHistoryQuery } from "../coaching/ask-workspace";
import { loadCoachingInvitations } from "../coaching/invitations";
beforeEach(() => {
  mocks.responses = [];
  mocks.fields = [];
  mocks.filters = [];
  mocks.rpc.mockReset();
});
describe("additive migration rollout compatibility", () => {
  it("preserves the same scoped legacy Ask history when only the new columns are absent", async () => {
    const row = {
      id: "old",
      question: "Question",
      answer: "Retained answer",
      citations: [],
      created_at: "2026-11-01",
    };
    mocks.responses.push({ data: null, error: { code: "42703" } }, { data: [row], error: null });
    await expect(
      askHistoryQuery("org", "user", { kind: "personal" }, "rep").queryFn(),
    ).resolves.toEqual([row]);
    expect(mocks.fields).toEqual([
      "id,question,answer,citations,created_at,action_id,action_key,snapshot",
      "id,question,answer,citations,created_at",
    ]);
    expect(mocks.filters.slice(0, 3)).toEqual(mocks.filters.slice(3));
    expect(mocks.filters.slice(0, 3)).toEqual([
      ["organization_id", "org"],
      ["user_id", "user"],
      ["scope_key", "personal::rep"],
    ]);
  });
  it("does not downgrade a denied history request", async () => {
    mocks.responses.push({ data: null, error: { code: "42501", message: "Denied" } });
    await expect(askHistoryQuery("org", "user", { kind: "calls" }).queryFn()).rejects.toMatchObject(
      { code: "42501" },
    );
    expect(mocks.fields).toHaveLength(1);
  });
  it("allows existing membership-based invite verification before the invitation table migration", async () => {
    mocks.responses.push({ data: null, error: { code: "PGRST205" } });
    await expect(loadCoachingInvitations("user")).resolves.toEqual([]);
  });
  it("preserves invitation query errors instead of treating them as no invitation", async () => {
    mocks.responses.push({ data: null, error: { code: "42501", message: "Denied" } });
    await expect(loadCoachingInvitations("user")).rejects.toMatchObject({ code: "42501" });
  });
});
