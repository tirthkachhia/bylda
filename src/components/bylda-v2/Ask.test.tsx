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
    act(() => host.querySelector<HTMLButtonElement>(".ed-scope > button")!.click());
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
  expect(host.querySelector(".ed-answer")).toBeNull();
});
it("opens a separate chat and restores the selected chat without mixing questions", async () => {
  const listThreads = vi
    .fn()
    .mockResolvedValue([
      { id: "previous", scope: "calls", title: "First call", updatedAt: "2026-12-12T01:00:00Z" },
    ]);
  const restoreConversation = vi.fn().mockResolvedValue([
    { id: "q", role: "user", content: "First call", evidenceIds: [] },
    {
      id: "a",
      historyId: "saved",
      role: "assistant",
      content: "Previous coaching",
      evidenceIds: [],
    },
  ]);
  const ask = vi
    .fn()
    .mockResolvedValue({ id: "next", role: "assistant", content: "New coaching", evidenceIds: [] });
  await render({
    mode: "live",
    ask,
    listThreads,
    restoreConversation,
  } as unknown as FrontendService);
  expect(host.textContent).toContain("Previous coaching");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="New chat"]')!.click());
  expect(host.textContent).not.toContain("Previous coaching");
  fill("New subject");
  await submit();
  expect(ask.mock.calls[0][0]).toHaveLength(1);
  expect(ask.mock.calls[0][3]).toMatch(/^[\da-f-]{36}$/);
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Saved chats"]')!.click(),
  );
  expect(host.querySelectorAll(".ed-chats button")).toHaveLength(2);
  await act(async () => host.querySelectorAll<HTMLButtonElement>(".ed-chats button")[1].click());
  expect(restoreConversation.mock.calls.at(-1)?.[2]).toBe("previous");
  expect(host.textContent).toContain("Previous coaching");
  expect(host.textContent).not.toContain("New coaching");
  fill("Why?");
  await submit();
  expect(ask.mock.calls[1][3]).toBe("previous");
  expect(ask.mock.calls[1][0][1].historyId).toBe("saved");
});
it("branches from an evidence answer and keeps the first chat intact", async () => {
  const branchChat = vi.fn().mockResolvedValue("branch");
  const listThreads = vi
    .fn()
    .mockResolvedValue([{ scope: "calls", id: "first", title: "Where?", updatedAt: "2026-12-01" }]);
  const restoreConversation = vi.fn(async (_scope, _signal, id) => [
    { id: "q", role: "user", content: "Where?", evidenceIds: [] },
    {
      id: "a",
      role: "assistant",
      content: "Look here",
      historyId: id + "-answer",
      evidenceIds: ["1"],
      sources: [{ id: "1", text: "First line", speaker: "rep", seconds: 0 }],
    },
  ]);
  const ask = vi
    .fn()
    .mockResolvedValue({ id: "new", role: "assistant", content: "A variation", evidenceIds: [] });
  await render({
    mode: "live",
    branchChat,
    listThreads,
    restoreConversation,
    ask,
  } as unknown as FrontendService);
  await act(async () =>
    [...host.querySelectorAll("button")]
      .find((b) => b.getAttribute("aria-label") === "Start new chat from this answer")!
      .click(),
  );
  expect(branchChat).toHaveBeenCalledWith(
    "calls",
    "first",
    "first-answer",
    expect.any(AbortSignal),
  );
  expect(restoreConversation.mock.calls.at(-1)?.[2]).toBe("branch");
  fill("Shorter");
  await submit();
  expect(ask.mock.calls[0][3]).toBe("branch");
  expect(ask.mock.calls[0][0][1].historyId).toBe("branch-answer");
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Saved chats"]')!.click(),
  );
  expect(host.querySelectorAll(".ed-chats button")).toHaveLength(2);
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
    expect(host.querySelector(".ed-answer")).toBeNull();
  }
  await submit();
  expect(ask.mock.calls[2][0]).toHaveLength(1);
  expect(host.querySelector('[aria-label="Question history"]')).toBeNull();
  expect(host.textContent).toContain("Answer first");
  fill(prompt);
  await submit();
  expect(host.textContent).toContain("Answer second");
  expect(host.querySelector("select")).toBeNull();
  const turns = host.querySelectorAll(".ed-feed article");
  expect([...turns].map((turn) => turn.querySelector("h2")?.textContent)).toEqual([
    "What happened?",
    "What happened?",
  ]);
  expect(turns[0].textContent).toContain("Answer first");
  expect(turns[1].textContent).toContain("Answer second");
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
it("keeps each answer paired with its own excerpts when switching questions", async () => {
  const base = { scope: "workspace", evidenceIds: [] };
  const source = {
    conversationId: "call-1",
    runKind: "canonical",
    runId: "review",
    speaker: "Buyer",
    seconds: 12,
  } as const;
  const history: AskMessage[] = [
    { ...base, id: "a", role: "user", content: "First question" },
    {
      ...base,
      id: "b",
      role: "assistant",
      content: "First answer",
      sources: [
        { ...source, id: "1", turnId: 7, text: "First line" },
        { ...source, id: "2", turnId: 8, text: "Second line" },
      ],
    },
    { ...base, id: "c", role: "user", content: "Second question" },
    { ...base, id: "d", role: "assistant", content: "Second answer" },
  ];
  await render({
    mode: "live",
    restoreConversation: async () => history,
  } as unknown as FrontendService);
  const [first, second] = host.querySelectorAll(".ed-feed article");
  expect(first.querySelector("h2")?.textContent).toBe("First question");
  expect(second.querySelector("h2")?.textContent).toBe("Second question");
  expect(second.querySelector("q")).toBeNull();
  expect(first.querySelector("details")?.open).toBe(false);
  act(() => first.querySelector("summary")!.click());
  expect(first.querySelector("details")?.open).toBe(true);
  expect(host.querySelector("q")?.textContent).toBe("First line");
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Next excerpt"]')!.click());
  expect(host.querySelector("q")?.textContent).toBe("Second line");
  act(() => host.querySelector<HTMLButtonElement>(".b2-evidence-reference")!.click());
  expect(go).toHaveBeenCalledWith("call", "canonical:review:8", "call-1");
});
it("sends a starter once in the current scope and makes the latest answer recoverable", async () => {
  const ask = vi.fn().mockResolvedValue({
    role: "assistant",
    content: "An example",
    id: "a",
    evidenceIds: [],
    scope: "workspace",
  });
  await render({ mode: "live", ask } as unknown as FrontendService, { area: "home" });
  const click = async (text: string) => {
    const button = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === text,
    )!;
    await act(async () => button.click());
  };
  await click("Show a missed objection");
  expect(ask).toHaveBeenCalledOnce();
  expect(ask.mock.calls[0][0][0].content).toBe("Show a missed objection");
  expect(ask.mock.calls[0][1]).toMatch(/^workspace/);
  await click("Ask another");
  expect(host.textContent).not.toContain("An example");
  await click("Latest answer");
  expect(host.textContent).toContain("An example");
});

it("rechecks a stored unsupported answer on request, selects the cited source and opens that exact call", async () => {
  const question = "how did ben answer his calls";
  const sources = ["Hello, Ben here.", "Thanks for calling."].map((text, i) => ({
    id: String(i + 1),
    conversationId: "c" + i,
    runId: "r" + i,
    runKind: "canonical",
    turnId: 3 + i,
    speaker: "rep",
    text,
    seconds: 0,
  }));
  const ask = vi.fn().mockResolvedValue({
    id: "new",
    role: "assistant",
    content: "Two openings [1, 2]",
    sources,
    evidenceIds: ["1", "2"],
  });
  await render({
    mode: "live",
    ask,
    restoreConversation: async () => [
      { role: "user", content: question, evidenceIds: [] },
      {
        role: "assistant",
        content:
          "I couldn’t find a supported answer in the excerpts I checked. Try asking about one moment.",
        evidenceIds: [],
      },
    ],
  } as unknown as FrontendService);
  expect(ask).not.toHaveBeenCalled();
  await act(async () =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Check again")!.click(),
  );
  expect(ask.mock.calls[0][0].at(-1).content).toBe(question);
  expect(host.querySelector("q")?.textContent).toBe(sources[0].text);
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Show excerpt 2"]')!.click());
  expect(host.querySelector("q")?.textContent).toBe(sources[1].text);
  act(() => host.querySelector<HTMLButtonElement>(".b2-evidence-reference")!.click());
  expect(go).toHaveBeenCalledWith("call", "canonical:r1:4", "c1");
});

it("keeps suggested replies above the composer and sends the chosen answer as their parent", async () => {
  const base = { scope: "calls", evidenceIds: [] };
  const sources = [{ id: "1", text: "What about price?", speaker: "customer", seconds: 0 }];
  const history = [
    { ...base, id: "q1", role: "user", content: "First question" },
    {
      ...base,
      id: "a1",
      role: "assistant",
      content: "Try: Is price your main concern? [1]",
      historyId: "older",
      sources,
    },
    { ...base, id: "q2", role: "user", content: "Next question" },
    {
      ...base,
      id: "a2",
      role: "assistant",
      content: "Ask about timing. [1]",
      historyId: "latest",
      sources,
    },
  ];
  const ask = vi
    .fn()
    .mockRejectedValueOnce(new Error("Retry"))
    .mockResolvedValueOnce({
      ...base,
      id: "a3",
      role: "assistant",
      content: "Try: Is it price?",
      historyId: "newer",
      sources,
    })
    .mockResolvedValueOnce({ ...base, id: "a4", role: "assistant", content: "Another reply" });
  await render({
    mode: "live",
    ask,
    restoreConversation: async () => history,
  } as unknown as FrontendService);
  const buttons = () => [
    ...host.querySelectorAll<HTMLButtonElement>('[aria-label="Suggested follow-ups"] button'),
  ];
  const reply = () =>
    act(() => host.querySelector<HTMLButtonElement>(".ed-byline button")!.click());
  expect(buttons().map((b) => b.textContent)).toEqual(["What should I say instead?", "Why?"]);
  expect(host.querySelector("form")?.previousElementSibling).toBe(buttons()[0].parentElement);
  reply();
  expect(host.querySelector(".ed-reply")?.textContent).toContain("First question");
  expect(buttons().map((b) => b.textContent)).toEqual(["Make it shorter", "Less salesy"]);
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Cancel reply"]')!.click());
  expect(buttons()[1].textContent).toBe("Why?");
  reply();
  await act(async () => buttons()[0].click());
  expect(ask).toHaveBeenCalledOnce();
  expect(ask.mock.calls[0][0].at(-2).historyId).toBe("older");
  expect(host.querySelector("input")?.value).toBe("Make it shorter");
  expect(buttons()).toHaveLength(0);
  await submit();
  expect(ask.mock.calls[1][0].at(-2).historyId).toBe("older");
  expect(host.querySelector(".ed-reply")).toBeNull();
  expect(host.querySelectorAll(".ed-feed article")).toHaveLength(3);
  await act(async () => buttons()[1].click());
  expect(ask.mock.calls[2][0].at(-2).historyId).toBe("newer");
  expect(ask.mock.calls[2][0].at(-1).content).toBe("Less salesy");
});
