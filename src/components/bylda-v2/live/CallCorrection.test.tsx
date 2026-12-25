import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import type { ConversationReview } from "../../../../supabase/functions/_shared/coaching/conversation-review";
import { CallCorrection } from "./CallCorrection";

const { edge, go } = vi.hoisted(() => ({ edge: vi.fn(), go: vi.fn() }));
vi.mock("@/lib/invokeEdge", () => ({ invokeEdge: edge }));
vi.mock("../context", () => ({
  useWorkspace: () => ({
    service: { context: { organizationId: "org", userId: "viewer" } },
    go,
  }),
}));

type Stage = NonNullable<ConversationReview["stages"]>[number];
const opening: Stage = {
  id: "opening",
  label: "Opening",
  state: "available",
  correction: {
    strength: true,
    buyer: null,
    buyerTime: null,
    rep: 0,
    repTime: 0,
    cue: "",
    mistake: "The rep asked permission to continue.",
    line: "Is now a good time to talk about your workflow?",
    why: "The buyer gets to choose whether to proceed.",
    model: "test",
    guided: false,
  },
};
const closing: Stage = {
  id: "closing",
  label: "Closing",
  state: "available",
  correction: {
    strength: false,
    buyer: 12,
    buyerTime: 76,
    rep: 13,
    repTime: 84,
    cue: "The buyer wanted a demo.",
    mistake: "The rep left the timing open.",
    line: "When would you like to see the workflow?",
    why: "Agreeing on a time makes follow-up easier.",
    model: "test",
    guided: true,
  },
  previous: { version: 3, line: "When should we talk again?" },
};
const pending: Stage[] = [
  { id: "opening", label: "Opening", state: "ready" },
  { id: "discovery", label: "Discovery", state: "withheld" },
  { id: "qualification", label: "Qualification", state: "no_match" },
  { id: "presentation", label: "Presentation", state: "no_match" },
  { id: "objections", label: "Objections", state: "no_match" },
  { id: "closing", label: "Closing", state: "ready" },
];
const review = (stages: Stage[], canGenerate = true): ConversationReview => ({
  state: "available",
  version: 4,
  canGenerate,
  stages,
});
let host: HTMLDivElement, root: ReturnType<typeof createRoot>, client: QueryClient;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  client.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
const find = (s: string) => host.querySelector<HTMLButtonElement>(s);
const click = async (s: string) => {
  const button = find(s);
  expect(button).toBeTruthy();
  await act(async () => button!.click());
};
const settle = async () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
async function render(data: ConversationReview) {
  edge.mockResolvedValueOnce(data);
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <CallCorrection call="call" run="run" />
      </QueryClientProvider>,
    ),
  );
  await settle();
}
const all = '[data-action="review-all"]';
const one = '[data-action="review-stage"]';
it("shows a manager all six stages, without spending model calls on navigation or missing evidence", async () => {
  await render(review(pending));
  expect(host.querySelectorAll("[data-stage]")).toHaveLength(6);
  expect(host.textContent).toContain("Team profile v4");
  await click('[data-stage="qualification"]');
  expect(host.textContent).toContain("doesn’t count against the rep");
  expect(find(one)).toBeNull();
  await click('[data-stage="discovery"]');
  expect(host.textContent).toContain("couldn’t verify");
  expect(find("blockquote")).toBeNull();
  expect(edge).toHaveBeenCalledTimes(1);
  expect(edge).toHaveBeenCalledWith(
    "coaching-practice",
    { kind: "conversation", call_id: "call", run_id: "run", action: "read" },
    expect.objectContaining({ timeoutMs: 15000, retries: 0 }),
  );
});
it.each([
  ["no_match", "refusal", "Possible refusal", "respect that choice"],
  ["no_match", "uncertain_stop", "Unclear reply", "only considered earlier turns"],
  ["no_match", "graded", "In call grade", "original assessment"],
  ["no_match", "screened", "Filtered", "privacy or transcript quality"],
  ["no_match", "no_signal", "No match", "clear exchange"],
  ["withheld", "evidence", "Unconfirmed", "confirm the proposed observation"],
  ["withheld", "wording", "No suitable line", "team profile"],
  ["withheld", "verification", "Unverified", "final check"],
  ["withheld", "changed", "Out of date", "no longer matches"],
] as const)(
  "explains %s for %s without offering a rewrite",
  async (state, reason, label, detail) => {
    await render(review([{ id: "discovery", label: "Discovery", state, reason }]));
    expect(find("[data-stage] small")?.textContent).toBe(label);
    expect(find("[data-feedback-stage]")?.textContent).toContain(detail);
    expect(host.textContent).toContain(
      state === "no_match" ? "doesn’t count against the rep" : "saved grade stays unchanged",
    );
    expect(find("[data-action], blockquote")).toBeNull();
    expect(edge).toHaveBeenCalledTimes(1);
  },
);
it("renders a rep-led strength and a correction with distinct transcript links and prior wording", async () => {
  await render(review([opening, closing]));
  expect(host.textContent).toContain("Another way to say it");
  expect(host.textContent).not.toContain("Say this instead");
  expect(host.querySelectorAll(".b2-link")).toHaveLength(1);
  await click(".b2-link");
  expect(go).toHaveBeenCalledWith("call", "canonical:run:0", "call");
  await click('[data-stage="closing"]');
  expect(host.textContent).toContain("Say this instead");
  expect(host.textContent).toContain("Buyer · 01:16");
  expect(host.textContent).toContain("Rep · 01:24");
  expect(host.textContent).toContain("Previous suggestion · v3");
  expect(host.textContent).toContain(closing.previous!.line);
  expect(host.textContent).toContain("Current offer and team playbook");
  await click(".b2-link:first-of-type");
  await click(".b2-link:last-of-type");
  expect(go).toHaveBeenCalledWith("call", "canonical:run:12", "call");
  expect(go).toHaveBeenCalledWith("call", "canonical:run:13", "call");
});
it("only shows approved current suggestions to a rep", async () => {
  await render(
    review(
      [pending[0], { ...pending[1], reason: "wording" }, ...pending.slice(2, -1), closing],
      false,
    ),
  );
  expect(host.querySelectorAll("[data-stage]")).toHaveLength(1);
  expect(host.textContent).toContain(closing.correction!.line);
  expect(host.textContent).not.toContain(closing.previous!.line);
  expect(host.textContent).not.toContain("No suitable line");
  expect(find("[data-action]")).toBeNull();
  expect(edge).toHaveBeenCalledTimes(1);
});
it("can review one stage without generating other ready stages", async () => {
  await render(review(pending));
  await click('[data-stage="closing"]');
  edge.mockResolvedValueOnce(review([...pending.slice(0, -1), closing]));
  await click(one);
  await settle();
  expect(edge).toHaveBeenCalledTimes(2);
  expect(edge).toHaveBeenLastCalledWith(
    "coaching-practice",
    {
      kind: "conversation",
      action: "generate",
      call_id: "call",
      run_id: "run",
      version: 4,
      stage: "closing",
    },
    expect.objectContaining({ timeoutMs: 75000, retries: 0 }),
  );
  expect(find("blockquote")?.textContent).toEqual(closing.correction!.line);
});
it("generates serially, retains the first approved reply on a failed request and resumes with just the remaining stage", async () => {
  await render(review(pending));
  const partial = review([opening, ...pending.slice(1)]);
  let finish!: (value: ConversationReview) => void;
  edge
    .mockReturnValueOnce(
      new Promise<ConversationReview>((resolve) => {
        finish = resolve;
      }),
    )
    .mockRejectedValueOnce(new Error("request failed"))
    .mockResolvedValueOnce(partial);
  await click(all);
  expect(find(all)?.disabled).toBe(true);
  expect(edge).toHaveBeenCalledTimes(2);
  await act(async () => finish(partial));
  await settle();
  expect(host.textContent).toContain("Completed stages are saved");
  expect(host.textContent).toContain(opening.correction!.line);
  edge.mockResolvedValueOnce(review([opening, ...pending.slice(1, -1), closing]));
  await click(all);
  await settle();
  expect(find(all)).toBeNull();
  expect(edge.mock.calls.map(([, body]) => body.stage ?? body.action)).toEqual([
    "read",
    "opening",
    "closing",
    "read",
    "closing",
  ]);
  await click('[data-stage="closing"]');
  expect(find("blockquote")?.textContent).toEqual(closing.correction!.line);
});
it("stops a batch if the team profile changes", async () => {
  await render(review(pending));
  edge.mockResolvedValueOnce({ ...review(pending), version: 5 });
  await click(all);
  await settle();
  expect(host.textContent).toContain("Team profile v5");
  expect(edge).toHaveBeenCalledTimes(2);
});
it("does not start another model request after leaving the call", async () => {
  await render(review(pending));
  let finish!: (value: ConversationReview) => void;
  edge.mockReturnValueOnce(
    new Promise<ConversationReview>((resolve) => {
      finish = resolve;
    }),
  );
  await click(all);
  const signal = edge.mock.calls[1][2].signal;
  act(() => root.render(null));
  expect(signal.aborted).toBe(true);
  await act(async () => finish(review([opening, ...pending.slice(1)])));
  expect(edge).toHaveBeenCalledTimes(2);
});

it("does not put feedback for the old profile back after an external refresh", async () => {
  await render(review(pending));
  let finish!: (value: ConversationReview) => void;
  edge.mockReturnValueOnce(
    new Promise<ConversationReview>((resolve) => {
      finish = resolve;
    }),
  );
  await click(all);
  const updated = { ...review(pending), version: 6 };
  edge.mockResolvedValue(updated);
  await act(async () => {
    client.setQueryData(
      ["sales-context", "org", "viewer", "call-correction", "call", "run"],
      updated,
    );
    finish(review([opening, ...pending.slice(1)]));
  });
  await settle();
  expect(host.textContent).toContain("Team profile v6");
  expect(host.textContent).not.toContain(opening.correction!.line);
  expect(edge.mock.calls.filter(([, body]) => body.action === "generate")).toHaveLength(1);
});
it("keeps the controls locked while another reviewer is generating feedback", async () => {
  await render(review([{ ...pending[0], state: "generating" }, ...pending.slice(1)]));
  expect(find(all)?.disabled).toBe(true);
  expect(host.textContent).toContain("Reviewing opening");
  expect(edge).toHaveBeenCalledTimes(1);
});

it("directs a manager with no sales context to the team setup", async () => {
  await render({ state: "setup", canGenerate: true });
  expect(find("a")?.getAttribute("href")).toBe("/app/settings?tab=sales-context");
  expect(find("[data-action]")).toBeNull();
});
it("does not show team setup to a rep", async () => {
  await render({ state: "setup", canGenerate: false });
  expect(host.textContent).toBe("");
});

it("keeps unsaved previews outside the shared profile and preserves each reviewed stage", async () => {
  await render({ state: "setup", canGenerate: true });
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "Payroll",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const response = (stages: Stage[]) => ({
    state: "available",
    canGenerate: true,
    preview: true,
    stages,
  });
  edge
    .mockResolvedValueOnce(response(pending))
    .mockResolvedValueOnce(response([opening, ...pending.slice(1)]))
    .mockResolvedValueOnce(response([...pending.slice(0, -1), closing]));
  await click("button[type=submit]");
  await click(all);
  expect(edge.mock.calls.slice(1).map((c) => [c[1].action, c[1].offer, c[1].stage])).toEqual([
    ["preview", "Payroll", undefined],
    ["preview", "Payroll", "opening"],
    ["preview", "Payroll", "closing"],
  ]);
  await click('[data-stage="closing"]');
  expect(host.textContent).toContain(closing.correction!.line);
  await click('[data-stage="opening"]');
  expect(host.textContent).toContain(opening.correction!.line);
  expect(
    client.getQueryData(["sales-context", "org", "viewer", "call-correction", "call", "run"]),
  ).toEqual({ state: "setup", canGenerate: true });
});
