import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi, afterEach } from "vitest";
import type { LiveObjective } from "@/lib/bylda-v2/development-service";
import type { FocusEvidence, Moment, ReviewWindow } from "@/lib/bylda-v2/focus-review";
import { RepProgress } from "./RepProgress";
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
const host = document.createElement("div");
let root = createRoot(host);
afterEach(() => {
  act(() => root.unmount());
  root = createRoot(host);
});
const open = vi.fn();
function fixture() {
  const m: Moment = {
    id: "e",
    runId: "run",
    repId: "self",
    callId: "call",
    anchor: 2,
    at: "2026-01-01",
    recordedAt: null,
    outcome: null,
    observed: false,
    evidence: {
      rep: [{ speaker: "rep", text: "I see.", turn_id: 2, start_s: null, end_s: null }],
      buyer: [
        { speaker: "customer", text: "Is it expensive?", turn_id: 1, start_s: null, end_s: null },
      ],
      context: [],
    },
  };
  const sample = {
    definitionId: "d",
    definitionVersion: 1,
    observed: 3,
    eligible: 6,
    calls: 3,
    rateAvailable: true,
    eventIds: ["a", "b", "c", "d", "e", "f"],
    period: { start: "start", end: "end" },
  };
  const objective = {
    id: "o",
    scope: "personal_projection",
    participantIds: ["self"],
    definitionId: "d",
    behavior: "listening",
    version: 1,
    baseline: sample,
    followUp: sample,
    status: "observing",
  } as LiveObjective;
  const after: Extract<ReviewWindow, { state: "current" }> = {
    state: "current",
    pending: 0,
    protocols: ["v1"],
    timeline: [false, true, true, false, false, true],
    examples: [m, { ...m, id: "f", observed: true }],
    outcomeCalls: 0,
  };
  const data = {
    ...objective,
    definition: "test",
    windows: { baseline: { ...after }, followUp: after },
  };
  const show = () =>
    act(() => root.render(<RepProgress data={data} objective={objective} open={open} />));
  return { m, sample, data, objective, after, show };
}
it("shows recent opportunity counts and opens the rep’s actual most recent miss", () => {
  const { show, m } = fixture();
  show();
  expect(host.textContent).toContain("checked understanding in 3 of your last 5 opportunities");
  const button = host.querySelector("button")!;
  expect(button.textContent).toBe("Review latest miss");
  act(() => button.click());
  expect(open).toHaveBeenLastCalledWith(m);
});
it("points to an observed example when the most recent five were all observed", () => {
  const { show, sample, after } = fixture();
  sample.observed = 5;
  after.timeline = [false, true, true, true, true, true];
  show();
  expect(host.textContent).toContain("5 of your last 5");
  act(() => host.querySelector("button")!.click());
  expect(open).toHaveBeenLastCalledWith(after.examples[1]);
});
it("never projects a team score, stale, disputed, mixed, sparse or untraceable evidence", () => {
  for (const mutate of [
    (f: ReturnType<typeof fixture>) => {
      f.objective.scope = "authorized_cohort";
    },
    (f: ReturnType<typeof fixture>) => {
      f.data.version = 7;
    },
    (f: ReturnType<typeof fixture>) => {
      f.objective.status = "disputed";
    },
    (f: ReturnType<typeof fixture>) => {
      f.after.pending = 1;
    },
    (f: ReturnType<typeof fixture>) => {
      f.after.protocols = ["x", "y"];
    },
    (f: ReturnType<typeof fixture>) => {
      f.after.timeline[1] = null;
    },
    (f: ReturnType<typeof fixture>) => {
      f.sample.observed = 6;
    },
    (f: ReturnType<typeof fixture>) => {
      f.sample.calls = 1;
    },
    (f: ReturnType<typeof fixture>) => {
      f.m.repId = "peer";
    },
    (f: ReturnType<typeof fixture>) => {
      f.m.id = "outside";
    },
    (f: ReturnType<typeof fixture>) => {
      f.m.evidence.buyer[0].text = "Do not call me again.";
    },
  ]) {
    const f = fixture();
    mutate(f);
    f.show();
    expect(host.textContent).toBe("");
  }
});
