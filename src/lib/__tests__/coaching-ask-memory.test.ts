import { expect, it } from "vitest";
import {
  followUpLesson,
  selectedContactLimit,
  retrieve,
} from "../../../supabase/functions/_shared/coaching/ask-retrieval";
import type { AskSource } from "../../../supabase/functions/_shared/coaching/ask-evidence";

function scenario(buyer: string, ending = "Thank you.") {
  const turns = Array.from({ length: 81 }, (_, turn_id) => ({
    turn_id,
    start_s: null,
    end_s: null,
    speaker: turn_id % 2 === 0 ? ("customer" as const) : ("rep" as const),
    text:
      turn_id === 40
        ? buyer
        : turn_id === 41
          ? "Let me check what is supported."
          : turn_id === 80
            ? ending
            : "Some unrelated detail.",
  }));
  const run = {
    kind: "canonical" as const,
    id: "current",
    rep_id: "rep",
    call_id: "call",
    source_snapshot: { resolved_turns: turns },
  };
  const previous: AskSource = {
    ...turns[40],
    run_id: "current",
    run_kind: "canonical",
    call_id: "call",
    id: "8",
  };
  const read = (prior: AskSource[]) =>
    retrieve("What should I say instead?", [run], [], false, false, ["current"], new Map(), prior)
      .sources;
  const sources = read([previous]);
  return { run, previous, sources, read };
}
it.each([
  ["Will it work with our current system?", "exact task"],
  ["Do we qualify?", "applicability question"],
  ["Who will notify us if we qualify?", "specialist"],
])(
  "keeps the cited exchange within the budget and suggests one evidence-bound lesson for %s",
  (buyer, expected) => {
    const { run, previous, sources } = scenario(buyer);
    expect(sources.length).toBeLessThanOrEqual(24);
    expect(sources.map((s) => s.turn_id)).toEqual(expect.arrayContaining([40, 41, 80]));
    const hint = followUpLesson([run], sources, [previous]);
    expect(hint?.buyer_source_id).toBe(sources.find((s) => s.turn_id === 40)?.id);
    expect(hint?.practice_tip).toContain(expected);
  },
);
it("keeps a contact restriction outside the opening and closing excerpts in view", () => {
  const { run, read, previous } = scenario("Do we qualify?");
  run.source_snapshot.resolved_turns[60].text = "Please do not call me again.";
  const sources = read([previous]);
  expect(selectedContactLimit([run], sources)?.turn_id).toBe(60);
  expect(
    selectedContactLimit(
      [run],
      sources.filter((s) => s.turn_id !== 60),
    ),
  ).toBeNull();
});
it("refuses stale, misattributed and different-call context", () => {
  const { previous, read } = scenario("Do we qualify?");
  for (const change of [
    { speaker: "rep" },
    { run_id: "changed" },
    { text: "A stale version" },
    { call_id: "other" },
  ])
    expect(read([{ ...previous, ...change }])).toEqual([]);
});
it("never adds a practice hint on a later restriction, missing reply or mixed calls", () => {
  const { run, sources, previous } = scenario("Do we qualify?", "Please do not call me again.");
  expect(followUpLesson([run], sources, [previous])).toBeUndefined();
  const clean = scenario("Do we qualify?");
  expect(
    followUpLesson(
      [clean.run],
      clean.sources.filter((s) => s.turn_id !== 41),
      [previous],
    ),
  ).toBeUndefined();
  expect(
    followUpLesson(
      [clean.run],
      [...clean.sources, { ...previous, run_id: "second", call_id: "second" }],
      [previous],
    ),
  ).toBeUndefined();
});
