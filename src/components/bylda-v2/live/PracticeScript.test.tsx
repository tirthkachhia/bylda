import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { PracticeScript } from "./PracticeScript";

const go = vi.hoisted(() => vi.fn());
vi.mock("../context", () => ({ useWorkspace: () => ({ go }) }));
const practice = {
  question: "What would you want the review to cover first?",
  when: "If they name a priority",
  follow: "What makes that important to you?",
  topic: "priorities",
  turn: 0,
  check: "Did the rep wait for an answer?",
  model: "test model",
};
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<PracticeScript practice={practice} call="call" run="run" />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const click = async (name: string) => {
  const button = Array.from(host.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(name),
  );
  expect(button).toBeDefined();
  await act(async () => button!.click());
};
it("paces the two questions, lets the rep self-check and opens the exact source", async () => {
  await click("Rehearse");
  expect(host.textContent).toContain(practice.question);
  expect(host.textContent).not.toContain(practice.follow);
  await click("Show follow-up");
  expect(host.textContent).toContain(practice.when);
  expect(host.textContent).toContain(practice.follow);
  expect(host.textContent).not.toContain(practice.check);
  await click("Check my approach");
  expect(host.textContent).toContain(practice.check);
  await click("Done");
  expect(go).not.toHaveBeenCalled();
  await click("Review the rep");
  expect(go).toHaveBeenCalledWith("call", "canonical:run:0", "call");
});
it("copies only the rehearsal, with a selectable fallback when denied", async () => {
  const writeText = vi
    .fn()
    .mockRejectedValueOnce(new Error("denied"))
    .mockResolvedValueOnce(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const expected = [practice.question, practice.when, practice.follow].join("\n");
  await click("Copy script");
  expect(host.querySelector("textarea")?.value).toBe(expected);
  await click("Copy script");
  expect(host.querySelector("textarea")).toBeNull();
  expect(writeText).toHaveBeenLastCalledWith(expected);
  expect(host.textContent).toContain("Script copied");
});
