import { expect, it } from "vitest";
import {
  askSubject,
  firstRepLine,
  followsOpenings,
  matchAskRep,
  openingAnswer,
} from "../../../supabase/functions/_shared/coaching/ask-openings";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";

it.each([
  ["how did ben answer his calls", "ben"],
  ["How does Ben Moore open his calls?", "ben moore"],
  ["Show me Ben’s opening lines", "ben"],
  ["How did María José greet her callers?", "maría josé"],
  ["What were O’Neal’s call openings?", "o'neal"],
  ["How did the rep answer the phone?", undefined],
])("understands the descriptive question %s", (q, name) => {
  expect(askSubject(q!)).toMatchObject({ name, aboutOpening: true, descriptive: true });
});
it.each([
  "How did Ben answer the customer's objections?",
  "How well did Ben open his calls?",
  "How did Ben answer his calls last week?",
  "How can Ben improve his greetings?",
  "How did Ben start his calls and close his calls?",
])("doesn't replace a different question with a sample %s", (q) => {
  expect(askSubject(q).descriptive).toBe(false);
});
it("doesn't resolve people mentioned in buyer speech as reps", () => {
  expect(askSubject("What did the buyer say about Ben?").name).toBeUndefined();
  expect(askSubject("How did I start my calls?").self).toBe(true);
  expect(askSubject("How did Ben handle the pricing objection?").name).toBe("ben");
});
it("avoids partial names, conflicting filters and ambiguous first names", () => {
  const reps = [
    { id: "a", name: "Ben" },
    { id: "b", name: "Ben Martin" },
    { id: "c", name: "Benson" },
  ];
  expect(matchAskRep("ben", reps).message).toContain("More than one");
  expect(matchAskRep("ben", reps, "b").rep?.id).toBe("b");
  expect(matchAskRep("ben martin", reps).rep?.id).toBe("b");
  expect(matchAskRep("ben", reps, "c").rep).toBeUndefined();
  expect(matchAskRep("ben", reps.slice(2)).rep).toBeUndefined();
});
it("uses the first rep line without relabeling callers or late dialogue", () => {
  const rows = sourceTurns(null, "Buyer: Hi there\nAgent: Welcome to the desk!\nRep: Good morning");
  expect(firstRepLine(rows)?.turn_id).toBe(1);
  expect(firstRepLine([rows[0]])).toBeUndefined();
  expect(firstRepLine([{ ...rows[1], start_s: 73 }, rows[2]])).toBeUndefined();
  expect(
    firstRepLine(sourceTurns(null, "Rep: Please leave your message after the tone.")),
  ).toBeUndefined();
  expect(firstRepLine(sourceTurns(null, "Unknown: Hello"))).toBeUndefined();
});
it("preserves citations per call while avoiding repeated examples and phone numbers in prose", () => {
  const sources = [
    "Hello, this is Ben.",
    "Hello, this is Ben.",
    "My number is 555-555-0100.",
    "How can I help?",
  ].map((text, i) => ({
    id: String(i + 1),
    call_id: "c" + i,
    run_id: "r" + i,
    turn_id: 0,
    speaker: "rep",
    text,
    start_s: null,
  }));
  const answer = openingAnswer(sources, "Ben Moore")!;
  expect(answer.answer).toContain("2 of 4 sampled calls");
  expect(answer.answer).toContain("“Hello, this is Ben.” [1]");
  expect(answer.answer).toContain("“How can I help?” [4]");
  expect(answer.answer).not.toMatch(/555|\[2\]/);
  expect(answer.citations).toEqual(sources);
});

it("keeps coaching follow-ups on the cited openings and recognizes a new subject", () => {
  const previous = { question: "how did ben answer his calls", citations: [{ id: "1" }] };
  expect(followsOpenings("What should he do differently?", previous)).toBe(true);
  expect(followsOpenings("How can David improve his openings?", previous)).toBe(false);
  expect(followsOpenings("How did the team open their calls?", previous)).toBe(false);
  expect(followsOpenings("What should he do differently?", { ...previous, citations: [] })).toBe(
    false,
  );
  expect(askSubject("How did the buyer answer the phone?").descriptive).toBe(false);
});
