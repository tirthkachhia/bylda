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
it("keeps the interpretation prominent and out of copied role-play dialogue", async () => {
  const finding = {
    need: "Buyer wants the current clock.",
    coaching: "Check how it feeds payroll.",
    next: "No appointment agreed.",
    evidence: [0, 1],
  };
  const scenario = "I need to keep this clock.";
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  act(() =>
    root.render(
      <PracticeScript
        practice={{ ...practice, source: "buyer", scenario, finding }}
        call="call"
        run="run"
      />,
    ),
  );
  expect(host.querySelector("strong")?.textContent).toBe(finding.coaching);
  const actual = host.querySelector('[aria-label="Call outcome"]');
  expect(actual?.textContent).toContain(finding.next);
  expect(actual?.closest("details")).toBeNull();
  expect(host.querySelector("details")?.textContent).not.toContain(finding.next);
  expect(host.textContent!.indexOf(finding.next)).toBeLessThan(host.textContent!.indexOf(scenario));
  await click("Copy script");
  expect(writeText).toHaveBeenCalledWith(
    ["Practice buyer · " + scenario, practice.question, practice.when, practice.follow].join("\n"),
  );
  await click("Review the buyer");
  expect(go).toHaveBeenCalledWith("call", "canonical:run:0", "call");
});
it("switches conditional paths and copies only the visible rehearsal", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const alternate = {
    when: "If they need a timeline",
    follow: "Which deadline are you working toward?",
  };
  act(() =>
    root.render(<PracticeScript practice={{ ...practice, alternate }} call="call" run="run" />),
  );
  expect(host.textContent).not.toContain(alternate.follow);
  await click("Try another buyer answer");
  expect(host.textContent).toContain(alternate.follow);
  expect(host.textContent).not.toContain(practice.follow);
  await click("Copy script");
  expect(writeText).toHaveBeenCalledWith(
    [practice.question, alternate.when, alternate.follow].join("\n"),
  );
  await click("Rehearse");
  expect(host.textContent).not.toContain(alternate.follow);
  await click("Show follow-up");
  expect(host.textContent).toContain(alternate.follow);
  await click("Check my approach");
  await click("Show first answer");
  expect(host.textContent).toContain(practice.follow);
  expect(host.textContent).not.toContain(practice.check);
  expect(host.textContent).not.toContain("Script copied");
});
it("links to the exact handoff turns in order, separately from the buyer cue", async () => {
  const finding = {
    need: "Feedback",
    coaching: "Check the timing.",
    next: "Call Friday",
    evidence: [0, 3, 9],
    actionEvidence: [9, 3, 3, 8],
  };
  act(() =>
    root.render(<PracticeScript practice={{ ...practice, finding }} call="call" run="run" />),
  );
  const links = Array.from(host.querySelectorAll(".b2-handoff-evidence button"));
  expect(links.map((b) => b.textContent)).toEqual(["Turn 4 ›", "Turn 10 ›"]);
  await click("Turn 10");
  expect(go).toHaveBeenCalledWith("call", "canonical:run:9", "call");
});
