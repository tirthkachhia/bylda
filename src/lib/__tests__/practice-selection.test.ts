import { it, expect } from "vitest";
import {
  modelSources,
  normalizeAskAnswer,
  reviewedAnswer,
} from "../../../supabase/functions/_shared/coaching/ask-evidence";
import { bestQuestion } from "../../../supabase/functions/_shared/coaching/practice-ranker";
import { practiceTurns } from "../../../supabase/functions/_shared/coaching/next-call-practice";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";

it("isolates the actual question from a scheduling introduction", () => {
  const question = "How many employees do you have on staff?";
  expect(bestQuestion("Is next week good? I set up the meetings. " + question)).toMatchObject({
    kind: "headcount",
    text: question,
  });
  expect(bestQuestion("Could we meet next week?")?.kind).toBe("admin");
  expect(bestQuestion("Do you provide retirement benefits to employees?")?.kind).toBe("benefits");
  expect(bestQuestion("Are we talking about a small or large payroll?")?.kind).toBe("scale");
});
it("ranks discovery before truncation, keeping real turn ids and honoring a refusal anywhere", () => {
  const rows = Array.from({ length: 14 }, () => "Rep: Would tomorrow morning work for a meeting?");
  rows.push("Rep: How many employees work across your sites?");
  const turns = sourceTurns(null, rows.join("\n"));
  const ranked = practiceTurns(turns);
  expect(ranked).toHaveLength(12);
  expect(ranked[0].turn).toBe(turns.at(-1)?.turn_id);
  expect(
    practiceTurns(sourceTurns(null, rows.concat("Buyer: Please stop calling me.").join("\n"))),
  ).toEqual([]);
});
it("uses exactly one citation namespace across calls and preserves navigation", () => {
  const sources = ["one", "two"].map((call_id, i) => ({
    call_id,
    run_id: "private",
    id: String(i + 1),
    turn_id: 57,
    speaker: "rep",
    text: i ? "How many employees work here?" : "How do you track time?",
    start_s: null,
  }));
  const writer = modelSources(sources),
    review = modelSources(sources, true);
  expect(writer[1]).toEqual({
    id: "2",
    call: 2,
    speaker: "rep",
    text: sources[1].text,
    start_s: null,
  });
  expect(review[1]).toEqual({
    turn_id: 2,
    call: 2,
    speaker: "rep",
    text: sources[1].text,
    start_s: null,
  });
  const answer = normalizeAskAnswer(
    { segments: [{ source_ids: ["2"], text: "The rep asked about headcount." }] },
    sources,
  )!;
  expect(answer.citations[0].turn_id).toBe(57);
  const verdict = (turn_id: number) =>
    reviewedAnswer(answer, {
      reviews: [
        {
          claim_id: answer.claims[0].claim_id,
          verdict: "supported",
          quotes: [{ turn_id, quote: "How many employees" }],
        },
      ],
    });
  expect(verdict(2)).toBe(true);
  expect(verdict(57)).toBe(false);
  expect(verdict(1)).toBe(false);
});

it("recovers imported second offsets without overriding an explicit timestamp", () => {
  const legacy = {
    speaker: "rep",
    text: "Which task takes the longest?",
    start_seconds: 6,
    end_seconds: 10,
  };
  const source = sourceTurns(
    [
      legacy,
      { ...legacy, start_s: null, end_s: 11 },
      { ...legacy, start_seconds: -2, end_seconds: "12" },
    ] as unknown as Parameters<typeof sourceTurns>[0],
    "",
  );
  expect(source.map((t) => [t.start_s, t.end_s])).toEqual([
    [6, 10],
    [null, 11],
    [null, null],
  ]);
});

it.each([
  ["Is your staff over twenty employees?", "headcount"],
  ["How many workers do you employ at the branches?", "headcount"],
  ["Do you provide benefits for staff?", "employeeBenefits"],
  ["Do workers get a pension?", "benefits"],
  ["How do you collect hours from time clocks?", "timekeeping"],
  ["Who is your payroll provider today?", "provider"],
  ["Can I reach the main contact?", "admin"],
  ["Could we book a meeting tomorrow?", "admin"],
  ["Which benefits are offered to employees?", "employeeBenefits"],
  ["Are there fewer than twenty employees?", "headcount"],
])("distinguishes discovery intent in an unseen question: %s", (q, kind) => {
  expect(bestQuestion(q)?.kind).toBe(kind);
});
