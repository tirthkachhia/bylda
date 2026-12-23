import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Ask } from "./Ask";
import { WorkspaceContext, type LocationState } from "./context";
import { emptyWorkspace, type AskMessage, type FrontendService } from "@/lib/bylda-v2/types";
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
Object.defineProperty(HTMLElement.prototype, "scrollTo", { value: vi.fn(), configurable: true });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
const go = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
async function render(service: FrontendService, location: LocationState = { area: "calls" }) {
  await act(async () =>
    root.render(
      <WorkspaceContext.Provider
        value={{
          data: emptyWorkspace(),
          role: "manager",
          service,
          location,
          go,
          notify: vi.fn(),
          reload: vi.fn(),
          setData: vi.fn(),
          personalId: "rep",
          callView: { current: null },
        }}
      >
        <Ask onClose={vi.fn()} />
      </WorkspaceContext.Provider>,
    ),
  );
}
function fill(value: string) {
  act(() => {
    const input = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}
it("returns from Team workspace to the selected Calls representative and resets when the filter clears", async () => {
  const ask = vi
    .fn()
    .mockResolvedValue({ id: "a", role: "assistant", content: "Answer", evidenceIds: [] });
  const restoreConversation = vi.fn().mockResolvedValue([]);
  const service = { mode: "live", ask, restoreConversation } as unknown as FrontendService;
  await render(service, { area: "calls", repId: "selected" });
  const initial = restoreConversation.mock.calls[0][0];
  expect(initial).toMatch(/^calls:selected /);
  for (const label of ["Team workspace", "My conversations", "Current view"]) {
    act(() =>
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Change scope")!.click(),
    );
    act(() =>
      [...host.querySelectorAll<HTMLButtonElement>(".b2-ask-scope button")]
        .find((b) => b.textContent === label)!
        .click(),
    );
  }
  fill("Quote the selected call");
  await submit();
  expect(ask.mock.calls[0][1]).toBe(initial);
  await render(service, { area: "calls" });
  expect(restoreConversation.mock.calls[1][0]).toMatch(/^calls ·/);
  expect(host.textContent).not.toContain("Quote the selected call");
});
it("blocks keyboard submissions until history restores, then preserves the question after failure", async () => {
  let finish!: (messages: AskMessage[]) => void;
  const ask = vi.fn().mockRejectedValue(new Error("Provider unavailable"));
  const service = {
    mode: "live",
    ask,
    restoreConversation: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  } as unknown as FrontendService;
  await render(service);
  fill("Inspect the source");
  await submit();
  expect(ask).not.toHaveBeenCalled();
  await act(async () => finish([]));
  await submit();
  expect(ask).toHaveBeenCalledOnce();
  expect(host.querySelector("input")?.value).toBe("Inspect the source");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Provider unavailable");
  expect(host.querySelector("input")?.maxLength).toBe(2000);
});
it("removes only interrupted attempts and keeps intentionally repeated questions paired", async () => {
  const answer = (id: string) => ({
    id,
    role: "assistant",
    content: "Answer " + id,
    evidenceIds: [],
    scope: "calls",
  });
  const ask = vi
    .fn()
    .mockRejectedValueOnce(new Error("Interrupted"))
    .mockRejectedValueOnce(new Error("Interrupted again"))
    .mockResolvedValueOnce(answer("first"))
    .mockResolvedValueOnce(answer("second"));
  await render({
    mode: "live",
    ask,
    restoreConversation: async () => [],
  } as unknown as FrontendService);
  const prompt = "  What happened?  ";
  fill(prompt);
  for (let i = 0; i < 2; i++) {
    await submit();
    expect(host.querySelector("input")?.value).toBe(prompt);
    expect(host.querySelector(".b2-message-user")).toBeNull();
  }
  await submit();
  expect(ask.mock.calls[2][0]).toHaveLength(1);
  expect(host.querySelector('[aria-label="Question history"]')).toBeNull();
  expect(host.textContent).toContain("Answer first");
  fill(prompt);
  await submit();
  expect(host.textContent).toContain("Answer second");
  expect([...host.querySelectorAll(".b2-message")].map((x) => x.textContent)).toEqual([
    "YouWhat happened?",
    "ByldaAnswer first",
    "YouWhat happened?",
    "ByldaAnswer second",
  ]);
});
it("sends only one request for repeated submissions while a response is pending", async () => {
  let finish!: (message: AskMessage) => void;
  const ask = vi.fn(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await render({
    mode: "live",
    ask,
    restoreConversation: async () => [],
  } as unknown as FrontendService);
  fill("Show the agreed next step");
  await submit();
  fill("A second question");
  await submit();
  expect(ask).toHaveBeenCalledOnce();
  await act(async () =>
    finish({
      id: "answer",
      role: "assistant",
      content: "A sourced answer",
      scope: "calls",
      evidenceIds: [],
    }),
  );
  expect(host.textContent).toContain("A sourced answer");
});
it("opens the exact retained source in the redesigned call review", async () => {
  const message: AskMessage = {
    id: "answer",
    role: "assistant",
    content: "A sourced answer",
    scope: "calls",
    evidenceIds: ["1"],
    sources: [
      {
        id: "1",
        conversationId: "call-1",
        runId: "run-1",
        turnId: 4,
        seconds: null,
        speaker: "rep",
        text: "Let's meet tomorrow",
      },
    ],
  };
  await render({
    mode: "live",
    restoreConversation: async () => [message],
  } as unknown as FrontendService);
  const citation = host.querySelector<HTMLButtonElement>(".b2-evidence-reference")!;
  act(() => citation.click());
  expect(go).toHaveBeenCalledWith("call", "source:run-1:4", "call-1");
});
it("resets the scope to the new workspace view when the service identity changes", async () => {
  const first = {
    mode: "live",
    restoreConversation: vi.fn(async () => []),
  } as unknown as FrontendService;
  const second = {
    mode: "live",
    restoreConversation: vi.fn(async () => []),
  } as unknown as FrontendService;
  await render(first, { area: "call", id: "old-call" });
  await render(second, { area: "reports" });
  expect(second.restoreConversation).toHaveBeenCalledWith(
    "reports · Authorized retained evidence",
    expect.any(AbortSignal),
  );
  expect(host.textContent).not.toContain("old-call");
});
