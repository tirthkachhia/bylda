import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, afterEach } from "vitest";
import { NextCallPractice } from "./NextCallPractice";
const edge = vi.hoisted(() => vi.fn());
vi.mock("@/lib/invokeEdge", () => ({ invokeEdge: edge }));
vi.mock("../context", () => ({
  useWorkspace: () => ({ service: { context: { organizationId: "org", userId: "viewer" } } }),
}));
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let client: QueryClient;
async function render(canGenerate: boolean) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  client = new QueryClient();
  edge.mockResolvedValueOnce({ state: "preview", canGenerate });
  root = createRoot(host);
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <NextCallPractice call="call" run="run" />
      </QueryClientProvider>,
    ),
  );
  await settle();
}
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  vi.unstubAllGlobals();
  edge.mockReset();
});
it("hides preview for viewers without generation access", async () => {
  await render(false);
  expect(host.textContent).toBe("");
  expect(edge).toHaveBeenCalledTimes(1);
});
it("requires explicit preview, keeps the offer out of the read cache and clears old output after edits", async () => {
  await render(true);
  const input = host.querySelector("input")!;
  const button = host.querySelector("button")!;
  expect(button.disabled).toBe(true);
  const edit = (text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  edit("  Payroll  ");
  expect(edge).toHaveBeenCalledTimes(1);
  edge.mockResolvedValueOnce({
    state: "available",
    practice: {
      question: "How do you track hours?",
      when: "If they describe a process",
      follow: "How do you check them?",
      check: "Check",
      turn: 2,
    },
  });
  await act(async () => button.click());
  await settle();
  expect(edge.mock.calls[1][1]).toEqual({
    call_id: "call",
    run_id: "run",
    action: "preview",
    offer: "Payroll",
  });
  expect(host.textContent).toContain("How do you track hours?");
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
    ),
  ).not.toContain("Payroll");
  edit("Benefits");
  expect(host.querySelector("blockquote")).toBeNull();
  expect(edge).toHaveBeenCalledTimes(2);
});
