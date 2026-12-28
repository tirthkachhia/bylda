import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { RepairCallTimes } from "./RepairCallTimes";
const sid = "CA" + "f".repeat(32);
const rpc = vi.fn(async () => ({ error: null })),
  invalidateQueries = vi.fn();
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries }) }));
vi.mock("@/lib/bylda-v2/sales-service", () => ({ salesDb: () => ({ rpc }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        is: () => chain,
        data: [{ id: "c1", created_at: "2025-01-01T00:00:00Z", filename: sid + ".wav" }],
      };
      return chain;
    },
  },
}));
it("requires a preview and confirmation, submitting only the verified time to the existing RPC", async () => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    value: true,
    configurable: true,
  });
  const host = document.createElement("div"),
    root = createRoot(host);
  act(() => root.render(<RepairCallTimes org="org" ids={["c1"]} />));
  const file = host.querySelector("input[type=file]")!;
  Object.defineProperty(file, "files", {
    value: [
      {
        size: 120,
        text: async () => "Call SID,Start Time,Other\n" + sid + ",2024-11-03T01:30:00-0500,private",
      },
    ],
  });
  await act(async () => {
    file.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(host.textContent).toContain("06:30:00Z");
  expect(host.textContent).not.toContain("private");
  const save = host.querySelector("button")!;
  expect(save.disabled).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
  act(() => host.querySelector<HTMLInputElement>("input[type=checkbox]")!.click());
  await act(async () => save.click());
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("complete_coaching_call_source", {
    p_org: "org",
    p_call: "c1",
    p_rep: null,
    p_started_at: "2024-11-03T06:30:00.000Z",
  });
  expect(invalidateQueries).toHaveBeenCalled();
  act(() => root.unmount());
});
