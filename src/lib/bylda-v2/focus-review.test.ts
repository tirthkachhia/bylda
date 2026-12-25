import { describe, expect, it } from "vitest";
import {
  compareFocus,
  nextFocus,
  focusTask,
  practiceFor,
  type Moment,
  type FocusEvidence,
} from "./focus-review";
import type { LiveObjective, SourceMeasurement } from "./development-service";
import type { Evidence } from "@/lib/coaching/behavior";

function sample(month: string, n: number): SourceMeasurement {
  return {
    eligible: 20,
    calls: 10,
    observed: n,
    period: { start: "2026-" + month + "-01", end: "2026-" + month + "-23", label: "Period" },
    sampleAdequate: true,
    rateAvailable: true,
    contextKeys: ["canonical-v1"],
    definitionId: "rule",
    definitionVersion: 2,
    eventIds: Array.from({ length: 20 }, (_, i) => month + i),
    cohortIds: ["a", "b"],
  };
}
function scenario() {
  const baseline = sample("09", 6),
    followUp = sample("10", 12);
  const o: LiveObjective = {
    id: "one",
    version: 3,
    scope: "authorized_cohort",
    participantIds: ["b", "a"],
    canManage: true,
    acknowledged: false,
    definitionId: "rule",
    behavior: "clarification",
    status: "completed",
    targetEligible: 20,
    title: "Clarify",
    evidenceIds: [],
    baseline,
    followUp,
    history: [],
    result: {
      conclusion: "descriptive_comparison",
      baseline: structuredClone(baseline),
      followUp: structuredClone(followUp),
      limitation: "",
    },
    activeWindowEnd: "2026-10-23",
    observationEnd: "2026-10-23",
  };
  const part = {
    state: "current" as const,
    pending: 0,
    examples: [],
    timeline: [],
    outcomeCalls: 0,
  };
  const data: FocusEvidence = {
    ...o,
    definition: "Rule",
    windows: { baseline: { ...part }, followUp: { ...part } },
  };
  return { o, data };
}
describe("review decisions", () => {
  it("calculates a descriptive difference against eligible opportunities rather than call counts", () => {
    const { o, data } = scenario();
    expect(compareFocus(o, data).points).toBe(30);
    for (const m of [o.result!.followUp!, data.followUp!]) m.observed = 0;
    expect(compareFocus(o, data).points).toBe(-30);
  });
  const cases: [string, (o: LiveObjective, d: FocusEvidence) => void][] = [
    [
      "changed saved end date",
      (o) => {
        o.result!.followUp!.period.end = "2026-10-24";
      },
    ],
    [
      "a potential refusal in the selected examples",
      (_, data) => {
        const later = data.windows.followUp!;
        if (later.state === "current")
          later.examples.push({
            id: data.followUp!.eventIds[0],
            callId: "call",
            runId: "run",
            repId: "a",
            at: "2026-10-12",
            anchor: 2,
            observed: false,
            outcome: null,
            recordedAt: null,
            evidence: {
              buyer: [turn(2, "customer", "Please stop calling me")],
              rep: [],
              context: [],
            },
          });
      },
    ],
    [
      "rep projection",
      (o, d) => {
        o.scope = d.scope = "personal_projection";
      },
    ],
    [
      "unreviewed",
      (o) => {
        o.status = "review";
      },
    ],
    [
      "no conclusion",
      (o) => {
        o.result!.conclusion = "no_conclusion";
      },
    ],
    [
      "stale version",
      (_, d) => {
        d.version++;
      },
    ],
    [
      "lost citation",
      (_, d) => {
        d.windows.baseline = { state: "changed" };
      },
    ],
    [
      "pending review",
      (_, d) => {
        if (d.windows.baseline.state === "current") d.windows.baseline.pending = 1;
      },
    ],
    [
      "different review methods",
      (_, d) => {
        if (d.windows.baseline.state === "current") d.windows.baseline.protocols = ["original"];
        if (d.windows.followUp?.state === "current")
          d.windows.followUp.protocols = ["paired-turns-v2"];
      },
    ],
    [
      "target missing",
      (o) => {
        o.targetEligible = 21;
      },
    ],
    [
      "invalid rate",
      (o) => {
        o.followUp!.observed = 22;
        o.result!.followUp!.observed = 22;
      },
    ],
    [
      "small sample",
      (o) => {
        o.baseline.sampleAdequate = false;
      },
    ],
    [
      "concentrated sample",
      (o) => {
        o.baseline.calls = o.result!.baseline!.calls = 2;
      },
    ],
    [
      "ineligible cohort",
      (o) => {
        o.followUp!.cohortIds = ["b"];
      },
    ],
    [
      "participant mismatch",
      (o) => {
        o.participantIds.push("c");
      },
    ],
    [
      "overlap",
      (o) => {
        o.baseline.period.end = o.followUp!.period.end;
      },
    ],
    [
      "repeated opportunity",
      (o) => {
        o.followUp!.eventIds[0] = o.result!.followUp!.eventIds[0] = o.baseline.eventIds[0];
      },
    ],
    [
      "changed rules",
      (o) => {
        o.followUp!.contextKeys = ["new"];
      },
    ],
    [
      "changed saved result",
      (o) => {
        o.result!.followUp!.eventIds.reverse();
      },
    ],
    [
      "post-review monitoring",
      (o) => {
        o.status = "monitoring";
      },
    ],
  ];
  it.each(cases)("withholds comparison for %s", (_, mutate) => {
    const { o, data } = scenario();
    mutate(o, data);
    expect(compareFocus(o, data).points).toBeUndefined();
  });
  it("prioritizes an actual decision for the selected person without changing the list", () => {
    const { o } = scenario();
    const ready = { ...o, status: "review" as const, id: "review", participantIds: ["a"] };
    const pending = { ...o, status: "disputed" as const, id: "disputed", participantIds: ["b"] };
    const items = [o, ready, pending];
    expect(nextFocus(items)).toBe(pending);
    expect(nextFocus(items, "a")).toBe(ready);
    expect(nextFocus(items, "other")).toBeUndefined();
    expect(items[0]).toBe(o);
    expect(
      focusTask({ ...o, status: "observing", targetEligible: 24 }, Date.parse("2026-10-15")).title,
    ).toContain("4 more");
  });
});
const turn = (turn_id: number, speaker: Evidence["speaker"], text: string): Evidence => ({
  turn_id,
  speaker,
  text,
  start_s: null,
  end_s: null,
});
function practice(buyer: Evidence[], rep: Evidence[]) {
  return practiceFor(
    { evidence: { context: buyer.slice(0, 1), buyer, rep } } as Moment,
    "clarification",
  );
}
it("keeps the last preceding buyer turn separate from later reactions and deduplicates context", () => {
  const drill = practice(
    [turn(2, "customer", "Why now?"), turn(0, "customer", "Hello"), turn(6, "customer", "I see.")],
    [turn(4, "rep", "I can explain")],
  );
  expect(drill?.ordered.map((t) => t.turn_id)).toEqual([0, 2, 4, 6]);
  expect(drill?.prompt?.text).toBe("Why now?");
  expect(drill?.response?.text).toBe("I can explain");
});
it("only uses the cited response and the buyer's preceding words to set up practice", () => {
  const moment = {
    evidence: {
      context: [turn(0, "rep", "Welcome")],
      buyer: [turn(1, "customer", "The price worries me"), turn(3, "customer", "Setup costs")],
      rep: [turn(2, "rep", "We can discount it")],
    },
  } as Moment;
  const drill = practiceFor(moment, "clarification");
  expect(drill?.suggestion).toContain("cost");
  expect(drill?.suggestion).not.toContain("Setup");
  expect(drill?.response?.turn_id).toBe(2);
});
it("does not turn a later buyer reaction into a cue for an earlier reply", () => {
  expect(
    practice([turn(3, "customer", "Okay")], [turn(1, "rep", "Thursday?")])?.prompt,
  ).toBeUndefined();
});
it.each(["Do not contact me", "No thanks", "Please take me off the list"])(
  "respects the buyer boundary %s",
  (text) => {
    const drill = practice(
      [turn(0, "customer", "How much?"), turn(3, "customer", text)],
      [turn(1, "rep", "Can we talk?")],
    );
    expect(drill?.suggestion).toContain("end the pitch");
    expect(drill?.response).toBeUndefined();
    expect(drill?.prompt?.text).toBe(text);
  },
);
