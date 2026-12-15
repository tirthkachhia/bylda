import { expect, it } from "vitest";
import {
  buildCanonicalBrief,
  type BriefFinding,
} from "../../../supabase/functions/_shared/coaching/canonical-brief";
import { coachingFor, adequate, comparable, ranked } from "../bylda-v2/coaching";
import type { CanonicalObservation, CanonicalExplorerRow } from "../bylda-v2/canonical";
const rep = {
  text: "Here is the price.",
  turn_id: 2,
  start_s: 0,
  end_s: 3,
  speaker: "rep" as const,
};
const sample: BriefFinding = {
  id: "finding",
  run_id: "run",
  call_id: "call",
  anchor: 2,
  behavior_key: "clarification",
  observed: false,
  evidence: { rep: [rep], buyer: [], context: [] },
};
it("uses the weakest adequate rate, retains a real win and limits evidence to three separate calls", () => {
  const rows = Array.from({ length: 15 }, (_, i) => ({
    ...sample,
    id: String(i),
    call_id: String(i % 4),
  }));
  const brief = buildCanonicalBrief(
    [...rows, { ...sample, id: "win", observed: true, behavior_key: "discovery" }],
    "listening",
  )!;
  expect(brief.headline).toContain("0 of 15");
  expect(brief.strength?.cited[0].canonical_source?.event_id).toBe("win");
  expect(brief.patterns[0].cited).toHaveLength(3);
  expect(brief.patterns[0].cited[0].start_s).toBe(0);
  expect(brief.recheck).toContain("no recorded chances");
  expect(buildCanonicalBrief([])).toBeNull();
});
it("stops a pitch after a refusal in a finding and its brief", () => {
  const item = {
    ...sample,
    evidence: {
      ...sample.evidence,
      buyer: [{ ...rep, speaker: "customer" as const, text: "No thanks" }],
    },
  };
  expect(buildCanonicalBrief([item])!.drill.line_to_practice).toContain("end the pitch");
  expect(
    coachingFor({ ...item, behavior_key: "clarification" } as unknown as CanonicalObservation)
      .action,
  ).toContain("end the pitch");
});
it("ignores tiny, unknown and legacy inverse rates and requires adequacy in both periods", () => {
  const rows = [
    ["discovery", 49, 57],
    ["premature", 1, 34],
    ["clarification", 0, 29],
    ["listening", 0, 0],
    ["next-step", 0, 3],
  ].map(([behavior, observed, eligible]) => ({
    behavior,
    current: { observed, eligible, sampleAdequate: true, calls: 3 },
    previous: { observed, eligible: 14, sampleAdequate: true, calls: 5 },
    comparable: true,
  })) as CanonicalExplorerRow[];
  const list = ranked(rows);
  expect(list).toHaveLength(4);
  expect(list.find((row) => adequate(row.current))?.behavior).toBe("clarification");
  expect(list.some(comparable)).toBe(false);
});
