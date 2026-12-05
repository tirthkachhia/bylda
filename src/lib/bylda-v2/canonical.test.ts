import { beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => ({ abortSignal: () => state.rpc(...args) }) },
}));
vi.mock("@/lib/invokeEdge", () => ({ invokeEdge: vi.fn() }));
import { canonicalProfilesQuery, canonicalObservationsQuery } from "./canonical";
beforeEach(() => {
  state.rpc.mockReset();
});
const ids = Array.from({ length: 205 }, (_, i) => `call-${String(i).padStart(3, "0")}`);
it("loads every fingerprint in bounded batches and propagates batch errors", async () => {
  state.rpc.mockImplementation(async (_name, args) => ({
    data: args.p_calls.map((callId: string) => ({ callId })),
    error: null,
  }));
  const query = canonicalProfilesQuery("org", [...ids, ids[0]]);
  const invoke = query.queryFn as (context: { signal: AbortSignal }) => Promise<unknown[]>;
  expect(await invoke({ signal: new AbortController().signal })).toHaveLength(205);
  expect(state.rpc.mock.calls.map(([, args]) => args.p_calls.length)).toEqual([100, 100, 5]);
  state.rpc.mockResolvedValueOnce({ data: null, error: new Error("Access revoked") });
  await expect(invoke({ signal: new AbortController().signal })).rejects.toThrow("Access revoked");
});
it("finishes each source page before advancing to the next call batch", async () => {
  state.rpc.mockImplementation(async (_name, args) => ({
    data: {
      items: [{ id: `${args.p_calls[0]}:${args.p_offset}` }],
      total: 101,
      nextOffset: args.p_offset === 0 ? 100 : null,
    },
    error: null,
  }));
  const query = canonicalObservationsQuery("org", { callIds: ids });
  const signal = new AbortController().signal;
  const first = await query.queryFn({ pageParam: query.initialPageParam, signal });
  expect(query.getNextPageParam(first)).toEqual({ batch: 0, offset: 100 });
  const second = await query.queryFn({ pageParam: first.next!, signal });
  expect(query.getNextPageParam(second)).toEqual({ batch: 1, offset: 0 });
  const last = await query.queryFn({ pageParam: { batch: 2, offset: 100 }, signal });
  expect(query.getNextPageParam(last)).toBeUndefined();
  expect(state.rpc.mock.calls.map(([, args]) => args.p_calls.length)).toEqual([100, 100, 5]);
});
