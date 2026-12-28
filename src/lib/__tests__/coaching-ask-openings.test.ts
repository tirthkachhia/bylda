import { expect, it } from "vitest";
import {
  askSubject,
  firstRepLine,
  followsEvidence,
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
  expect(followsEvidence("What should he do differently?", previous)).toBe(true);
  expect(followsEvidence("How can David improve his openings?", previous)).toBe(false);
  expect(followsEvidence("How did the team open their calls?", previous)).toBe(false);
  expect(followsEvidence("What should he do differently?", { ...previous, citations: [] })).toBe(
    false,
  );
  expect(askSubject("How did the buyer answer the phone?").descriptive).toBe(false);
});
import {
  retrieve,
  evidenceFallback,
} from "../../../supabase/functions/_shared/coaching/ask-retrieval";
it.each([
  "Which objections did Ben face?",
  "What should Ben practice?",
  "What is Ben’s win rate?",
  "How many deals did Ben win?",
  "Give me feedback for Ben",
  "Rewrite Ben’s pitch",
  "How was Ben doing?",
  "What did Ben miss?",
  "Does Ben listen?",
])("resolves authorized subject for %s", (q) => expect(askSubject(q).name).toBe("ben"));
it("skips connection checks but does not invent a rep", () => {
  const turns = sourceTurns(
    null,
    "Customer: Hello?\nRep: Hello?\nCustomer: Hello.\nRep: Hi, this is Alex from the office.",
  );
  expect(firstRepLine(turns)?.turn_id).toBe(3);
  expect(firstRepLine(turns.slice(0, 2))?.turn_id).toBe(1);
});
it("retrieves saved analysis only for intact and undisputed evidence", () => {
  const turns = sourceTurns(null, "Customer: It won't fit.\nRep: What would need to change?");
  const run = {
    id: "r",
    kind: "canonical" as const,
    rep_id: "b",
    call_id: "c",
    source_snapshot: { resolved_turns: turns },
  };
  const hint = {
    run_id: "r",
    call_id: "c",
    behavior_key: "clarification",
    observed: true,
    explanation: "Asked about fit",
    evidence: { rep: [turns[1]], buyer: [turns[0]] },
    coaching_canonical_disputes: [],
  };
  const { sources, notes } = retrieve(
    "How did the rep handle objections?",
    [run, run],
    [
      hint,
      { ...hint, coaching_canonical_disputes: [{ status: "open" }] },
      { ...hint, run_id: "stale" },
      { ...hint, evidence: { rep: [{ ...turns[1], text: "Something else." }] } },
    ],
    false,
    false,
    [],
    new Map(),
  );
  expect(notes).toHaveLength(1);
  expect(notes[0].source_ids).toEqual(["2", "1"]);
  expect(sources).toHaveLength(2);
  const gap = evidenceFallback("Did the rep clarify?", sources, notes, false);
  expect(gap.answer).toContain(turns[1].text);
  expect(gap.answer).not.toContain(hint.explanation);
  expect(evidenceFallback("What about the budget?", sources, notes, false).citations).toEqual([]);
});
it("ranks actual exchange relevance before sample limits without losing a second rep", () => {
  const runs = Array.from({ length: 16 }, (_, i) => ({
    id: "r" + i,
    kind: "canonical" as const,
    rep_id: i === 14 ? "a" : "b",
    call_id: "c" + i,
    source_snapshot: {
      resolved_turns: sourceTurns(
        null,
        i === 15 ? "Customer: We have a renewal in May." : "Rep: Hello.",
      ),
    },
  }));
  const result = retrieve(
    "What about renewal?",
    runs,
    [],
    false,
    false,
    [],
    new Map([
      ["a", "Ada"],
      ["b", "Ben"],
    ]),
  );
  expect(result.sources[0].call_id).toBe("c15");
  expect(result.profiles[1].rep).toBe("Ada");
  expect(result.profiles).toHaveLength(6);
});

it("finds the first person after a phone menu without using later greetings or voicemail", () => {
  const turns = sourceTurns(
    null,
    "Unknown: Please press 1\nUnknown: Please hold while I transfer you\nCustomer: Hello?\nRep: Hello?\nCustomer: Hello.\nRep: Hi, could I speak to Alex?",
  ).map((t, i) => ({ ...t, start_s: [0, 20, 78, 79, 80, 81][i] }));
  expect(firstRepLine(turns)?.turn_id).toBe(5);
  expect(
    firstRepLine(turns.map((t) => ({ ...t, text: "Ordinary conversation." }))),
  ).toBeUndefined();
  expect(
    firstRepLine([{ ...turns[0], text: "Please leave a message." }, ...turns.slice(1)]),
  ).toBeUndefined();
});
it("does not use a common word to invent an answer about compensation", () => {
  const source = {
    id: "4",
    run_id: "r",
    call_id: "c",
    turn_id: 0,
    speaker: "rep",
    start_s: null,
    text: "Did you need those two?",
  };
  const result = evidenceFallback(
    "What was the exact commission on those calls?",
    [source],
    [],
    false,
  );
  expect(result.answer).toContain("compensation record");
  expect(result.citations).toEqual([]);
});
it.each([
  "How can he make his opener clearer? Give me a script for one call.",
  "Give me a script for handling pushback.",
  "Any feedback on discovery?",
  "Show me a script for the next call.",
])("does not confuse a request with a rep name %s", (q) =>
  expect(askSubject(q).name).toBeUndefined(),
);
it("recognizes a live service desk even if the menu offered voicemail", () => {
  const turns = sourceTurns(
    null,
    "Unknown: Press 1 for voicemail or dial an extension\nCustomer: Good morning. My name is Alex, how may I help?\nRep: Hi, is the owner in?\nCustomer: Who is calling?",
  ).map((t, i) => ({ ...t, start_s: [0, 126, 131, 136][i] }));
  expect(firstRepLine(turns)?.turn_id).toBe(2);
  expect(firstRepLine(turns.slice(0, 3))).toBeUndefined();
});

it("refreshes an explicit rep selection without losing pronoun follow-ups", () => {
  const previous = { question: "How does the rep start his calls?", citations: [{ id: "1" }] };
  expect(followsEvidence(previous.question, previous)).toBe(false);
  expect(
    followsEvidence("How can he make his opener clearer? Give me a script for one call.", previous),
  ).toBe(true);
  expect(followsEvidence("How did Ben handle objections?", previous)).toBe(false);
});
