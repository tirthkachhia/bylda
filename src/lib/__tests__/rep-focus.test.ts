// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  loadRepFocus,
  selectRepFocus,
} from "../../../supabase/functions/_shared/coaching/rep-focus";
import type { CanonicalKey } from "../../../supabase/functions/_shared/coaching/canonical-behaviors";

const id = (n: number) => "11111111-0000-4000-8000-" + String(n).padStart(12, "0");
const inputs = [id(1), id(2), id(3)] as const;
const series = (skill: CanonicalKey, counts: number[], opportunities = 2) =>
  counts.map((missed, i) => ({ skill, missed, opportunities, position: i + 1 }));
const good = series("clarification", [1, 2, 0]);
const focus = { skill: "clarification", missed: 3, opportunities: 6 };

describe("rep focus", () => {
  it("returns only the skill and real counts, independent of query order", () => {
    expect(selectRepFocus([...good].reverse())).toEqual(focus);
    expect(selectRepFocus(good.map((x) => ({ ...x, text: "not a model input" })))).toEqual(focus);
  });
  it("requires distinct missed calls, three contributing calls and five opportunities", () => {
    for (const rows of [
      [],
      series("discovery", [22], 22),
      series("discovery", [9, 9], 9),
      series("discovery", [1, 1, 1, 1], 1),
      series("discovery", [30, 0, 0], 30),
      series("discovery", [0, 0, 0]),
    ])
      expect(selectRepFocus(rows)).toBeNull();
    expect(selectRepFocus(series("next-step", [1, 1, 0, 0, 0], 1))?.opportunities).toBe(5);
  });
  it("retires an old pattern after two clean relevant calls and allows a new recurrence", () => {
    const old = series("listening", [0, 0, 1, 2, 2, 2]);
    expect(selectRepFocus(old)).toBeNull();
    expect(selectRepFocus([...old, ...good])).toEqual(focus);
    expect(selectRepFocus(series("listening", [2, 1, 0, 0, 1, 2]))).toEqual({
      skill: "listening",
      missed: 6,
      opportunities: 12,
    });
    expect(selectRepFocus(series("listening", [1, 0, 0, 0, 2, 2]))).toBeNull();
  });
  it("balances calls, keeps skills separate and never counts absent opportunities", () => {
    const other = [
      { skill: "discovery", missed: 40, opportunities: 40, position: 1 },
      ...series("discovery", [0, 1, 0, 0]).map((x) => ({ ...x, position: x.position + 1 })),
    ];
    expect(selectRepFocus([...good, ...other])).toEqual(focus);
    expect(
      selectRepFocus([
        ...good.map((x) => ({ ...x, position: x.position * 5 })),
        ...series("next-step", [0, 0, 0]),
      ]),
    ).toEqual(focus);
    expect(selectRepFocus([...series("listening", [1, 2, 0]), ...good])).toEqual(focus);
  });
  it("rejects ambiguous duplicates, corrupt data, unsupported skills and overflows", () => {
    for (const row of [
      null,
      good[1],
      ...[
        { skill: "premature" },
        { opportunities: 0 },
        { missed: 5 },
        { missed: -1 },
        { missed: "2" },
        { position: 51 },
        { position: 1.5 },
        { opportunities: Number.MAX_SAFE_INTEGER },
      ].map((x) => ({ ...good[0], position: 4, ...x })),
    ])
      expect(selectRepFocus([...good, row])).toBeNull();
  });
  it("uses one scoped RPC and degrades safely if history cannot be read", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: good, error: null })
      .mockResolvedValueOnce({ data: good, error: { message: "query" } })
      .mockRejectedValueOnce(new Error("unavailable"));
    expect(await loadRepFocus({ rpc }, ...inputs)).toEqual(focus);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("coaching_rep_history", {
      p_org: id(1),
      p_rep: id(2),
      p_call: id(3),
    });
    expect(await loadRepFocus({ rpc }, ...inputs)).toBeNull();
    expect(await loadRepFocus({ rpc }, ...inputs)).toBeNull();
    expect(await loadRepFocus({ rpc }, id(1), "", id(3))).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(3);
  });
});
// Compile the structural type against the application's real client.
export const compatible = (client: SupabaseClient) => loadRepFocus(client, ...inputs);
