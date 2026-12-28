import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, afterEach } from "vitest";
import { NextCallPractice } from "./NextCallPractice";
const edge = vi.hoisted(() => vi.fn());
const go = vi.hoisted(() => vi.fn());
vi.mock("@/lib/invokeEdge", () => ({ invokeEdge: edge }));
vi.mock("../context", () => ({
  useWorkspace: () => ({ go, service: { context: { organizationId: "org", userId: "viewer" } } }),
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
  go.mockReset();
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
      contextTurn: 0,
      focus: "pay cycle",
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
  const links = host.querySelectorAll<HTMLButtonElement>("details .b2-link");
  expect(links[1].textContent).toContain("Buyer context");
  act(() => links[1].click());
  expect(go).toHaveBeenCalledWith("call", "canonical:run:0", "call");
  edit("Benefits");
  expect(host.querySelector("blockquote")).toBeNull();
  expect(edge).toHaveBeenCalledTimes(2);
});

it("identifies provider outages without blaming the user's offer", async () => {
  await render(true);
  const input = host.querySelector("input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "Payroll",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  edge.mockRejectedValueOnce(Object.assign(new Error("internal"), { code: "MODEL_UNAVAILABLE" }));
  await act(async () => host.querySelector("button")!.click());
  await settle();
  expect(host.querySelector("[role=alert]")?.textContent).toContain("temporarily unavailable");
  expect(host.textContent).not.toContain("internal");
  expect(edge).toHaveBeenCalledTimes(2);
});

it("identifies simulated buyer words and links the rehearsal to the original buyer turn", async () => {
  await render(true);
  const input = host.querySelector("input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "Payroll",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  edge.mockResolvedValueOnce({
    state: "available",
    practice: {
      source: "buyer",
      scenario: "I need a quote.",
      turn: 0,
      topic: "a request for a quote",
      question: "How many people do you pay?",
      when: "If they share headcount",
      follow: "How often do you pay them?",
      check: "Did I scope the quote?",
    },
  });
  await act(async () => host.querySelector("button")!.click());
  await settle();
  expect(host.textContent).toContain("Simulated buyer");
  expect(host.textContent).not.toContain("The rep asked");
  const click = (text: string) =>
    act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === text)!.click());
  click("Rehearse");
  expect(host.textContent).toContain("I need a quote.");
  expect(host.textContent).not.toContain("How often do you pay them?");
  click("Show follow-up");
  expect(host.textContent).toContain("How often do you pay them?");
  const link = host.querySelector<HTMLButtonElement>("details .b2-link")!;
  expect(link.textContent).toContain("Review the buyer’s words");
  act(() => link.click());
  expect(go).toHaveBeenCalledWith("call", "canonical:run:0", "call");
});
it("keeps a verified finding visible when rehearsal was withheld", async () => {
  await render(true);
  const input = host.querySelector("input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "Payroll",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  edge.mockResolvedValueOnce({
    state: "withheld",
    finding: {
      need: "Keep time entry.",
      coaching: "Verify the buyer's priority.",
      next: "No appointment agreed.",
      evidence: [0, 1],
    },
  });
  await act(async () => host.querySelector("button")!.click());
  await settle();
  expect(host.textContent).toContain("Verify the buyer's priority.");
  expect(host.textContent).not.toContain("Rehearse");
  act(() => host.querySelector<HTMLButtonElement>(".b2-link")!.click());
  expect(go).toHaveBeenCalledWith("call", "canonical:run:0", "call");
});
it("rates the authorized shared script without generating it again", async () => {
  edge.mockResolvedValueOnce({
    shared: true,
    state: "available",
    practice: {
      question: "When works?",
      when: "If they ask",
      follow: "Would Friday work?",
      check: "Check",
      turn: 1,
    },
  });
  await render(true);
  edge.mockReset();
  edge.mockResolvedValueOnce({ state: "rated", useful: false });
  const no = [...host.querySelectorAll("button")].find((b) => b.textContent === "No")!;
  await act(async () => no.click());
  await settle();
  expect(edge.mock.calls[0][1]).toEqual({
    call_id: "call",
    run_id: "run",
    action: "rate",
    useful: false,
  });
  expect(no.getAttribute("aria-pressed")).toBe("true");
  expect(edge).toHaveBeenCalledTimes(1);
});

it("restores, updates, and clears an optional reason without fetching another rehearsal", async () => {
  edge.mockResolvedValueOnce({
    shared: true,
    state: "available",
    useful: false,
    reason: "wrong_context",
    practice: {
      question: "Which deadline matters?",
      when: "If they answer",
      follow: "What comes next?",
      turn: 1,
    },
  });
  await render(true);
  edge.mockReset();
  const select = host.querySelector("select")!;
  expect(select.value).toBe("wrong_context");
  edge.mockResolvedValueOnce({ state: "rated", useful: false, reason: "unsupported_claim" });
  await act(async () => {
    select.value = "unsupported_claim";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
  expect(edge.mock.calls[0][1]).toEqual({
    call_id: "call",
    run_id: "run",
    action: "rate",
    useful: false,
    reason: "unsupported_claim",
  });
  expect(select.value).toBe("unsupported_claim");
  edge.mockResolvedValueOnce({ state: "rated", useful: true, reason: null });
  const yes = [...host.querySelectorAll("button")].find((button) => button.textContent === "Yes")!;
  await act(async () => yes.click());
  await settle();
  expect(edge.mock.calls[1][1]).toEqual({
    call_id: "call",
    run_id: "run",
    action: "rate",
    useful: true,
    reason: null,
  });
  expect(yes.getAttribute("aria-pressed")).toBe("true");
  expect(host.querySelector("select")).toBeNull();
  expect(edge).toHaveBeenCalledTimes(2);
});
