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
  hasExchangeSupport,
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

const lastAnswer = { question: "How did Alex handle pricing?", citations: [{ run_id: "r" }] };
it.each([
  "why?",
  "how so",
  "more",
  "another one",
  "what else?",
  "what next",
  "what about pricing?",
  "and objections?",
  "show me the evidence",
  "Give me an example",
  "make it less salesy",
  "shorter pls",
  "turn that into an email",
  "rewrite that",
  "next steps?",
  "what should I say instead?",
  "Ok, can you give me a script?",
  "what about his close?",
  "any pushback?",
  "did he get a mtg?",
  "where exactly?",
  "show me another example",
  "why not",
  "how about discovery",
])("uses cited history for a conversational follow-up %s", (q) => {
  expect(askSubject(q).name).toBeUndefined();
  expect(followsEvidence(q, lastAnswer)).toBe(true);
  expect(followsEvidence(q)).toBe(false);
  expect(followsEvidence(q, { ...lastAnswer, citations: [] })).toBe(false);
});
it.each([
  ["what about ben?", "ben"],
  ["Same for María José", "maría josé"],
  ["and O’Neal?", "o'neal"],
  ["Ben's opener?", "ben"],
  ["Sam: objections", "sam"],
  ["how about Drew's follow ups?", "drew"],
  ["could you show me Ben’s greetings please?", "ben"],
  ["did Ben get a mtg?", "ben"],
])("switches cleanly to a named rep for %s", (q, name) => {
  expect(askSubject(q).name).toBe(name);
  expect(followsEvidence(q, lastAnswer)).toBe(false);
});
it.each([
  "what about the team?",
  "show me his other calls",
  "compare their openers",
  "show me another example across all reps",
  "how do they compare with my calls?",
  "how did they do across the workspace?",
  "how did the selected rep handle it?",
  "did the buyer say anything about Ben?",
  "what's the win rate?",
])("does not inherit the prior sample for %s", (q) => {
  expect(followsEvidence(q, lastAnswer)).toBe(false);
});
it.each([
  ["pricing?", "It's too expensive."],
  ["mtg?", "Send me a calendar invite."],
  ["who decides?", "We need approval from the owner."],
])("finds the relevant middle exchange for %s", (q, line) => {
  const turns = Array.from({ length: 52 }, (_, i) => ({
    turn_id: i,
    text: i === 27 ? line : "Other text.",
    speaker: "customer" as const,
    start_s: null,
    end_s: null,
  }));
  const { sources } = retrieve(
    q,
    [
      {
        id: "r",
        call_id: "c",
        kind: "canonical",
        rep_id: "b",
        source_snapshot: { resolved_turns: turns },
      },
    ],
    [],
    false,
    false,
    ["r"],
    new Map(),
  );
  expect(sources.map((t) => t.turn_id)).toEqual(expect.arrayContaining([26, 27, 28]));
  expect(evidenceFallback(q, sources, [], false).citations).toEqual([]);
});

it.each([
  "What happened after that?",
  "Show me the exact quote",
  "What did the buyer say next?",
  "Where is the evidence?",
  "What was the buyer's response?",
  "Give me a sharper version",
  "Make it sound more like me",
  "How could I respond to that?",
  "Draft a follow-up email based on that",
])("anchors a continuation to the selected answer for %s", (q) => {
  expect(followsEvidence(q, lastAnswer)).toBe(true);
  expect(followsEvidence(q)).toBe(false);
});
it.each([
  "What patterns do you notice in Ben's calls?",
  "What are prospects pushing back on with Ben?",
  "Which objections keep coming up for Ben?",
  "Could you coach Ben on price?",
  "What should I tell Ben about his calls?",
])("prefers an explicit rep to old context for %s", (q) => {
  expect(askSubject(q).name).toBe("ben");
  expect(followsEvidence(q, lastAnswer)).toBe(false);
});
it.each([
  "What did the caller mean by “coach Ben on price”?",
  "Did the buyer mention Ben?",
  "Show me an email from Ben",
  "How did the rep respond to Ben?",
])("keeps names in buyer context out of rep selection for %s", (q) => {
  expect(askSubject(q).name).toBeUndefined();
});

it.each([
  "When buyers said they already had a provider, what did Ben ask next? Give a real example.",
  "Which competitor names did buyers mention to Ben? Please quote the buyer.",
  "Did any of Ben’s calls turn into closed deals? How much revenue was confirmed?",
  "How much revenue did Ben generate?",
  "What did Ben say when someone said they were busy?",
])("keeps the named rep for %s", (q) => expect(askSubject(q).name).toBe("ben"));

it.each([
  ["What did the rep say when someone said they were busy?", "I'm in a meeting."],
  [
    "When buyers said they already had a provider, what did the rep ask next?",
    "We already have a payroll provider.",
  ],
])("keeps a real exchange for %s and never invents a reply", (q, line) => {
  const fixture = (id: string, text: string) => ({
    id,
    call_id: id,
    rep_id: "r",
    kind: "canonical" as const,
    source_snapshot: { resolved_turns: sourceTurns(null, text) },
  });
  const distractor = fixture(
    "d",
    "Customer: Hello.\nRep: Are you busy? Do you already have a provider?",
  );
  const example = fixture("e", "Customer: " + line + "\nRep: What would work for you?");
  const { sources } = retrieve(q, [distractor, example], [], false, false, [], new Map());
  expect(sources[0].run_id).toBe("e");
  const result = evidenceFallback(q, sources, [], false);
  expect(result.citations.map((t) => t.text)).toEqual([line, "What would work for you?"]);
  for (const bad of [
    sources.slice(2),
    [sources[0], sources[3]],
    [sources[0], { ...sources[1], turn_id: 3 }],
    [sources[0], { ...sources[1], text: "Call me at 555-0100." }],
  ])
    expect(evidenceFallback(q, bad, [], false).citations).toEqual([]);
});
it("requires a buyer cue before a seller reply and distinguishes in-house payroll", () => {
  const q = "When buyers said they already had a provider, what did Ben ask next?";
  const buyer = {
    id: "1",
    call_id: "c",
    run_id: "r",
    turn_id: 5,
    start_s: null,
    speaker: "customer",
    text: "We go through our bank.",
  };
  const rep = { ...buyer, id: "2", turn_id: 6, speaker: "rep", text: "Got it." };
  expect(hasExchangeSupport(q, [rep])).toBe(false);
  expect(hasExchangeSupport(q, [buyer, rep])).toBe(true);
  expect(hasExchangeSupport(q, [buyer, { ...rep, run_id: "stale" }])).toBe(false);
  expect(
    hasExchangeSupport(q, [{ ...buyer, text: "We have our own payroll software." }, rep]),
  ).toBe(false);
  expect(evidenceFallback(q, [buyer, rep], [], false).answer).toContain(
    "doesn’t contain a question",
  );
});
it("separates an immediate acknowledgment from the next explicit question in the same authorized call", () => {
  const q = "When buyers said they already had a provider, what did Ben ask next?";
  const turns = sourceTurns(
    null,
    "Customer: We have a payroll provider.\nRep: Okay.\nCustomer: Yes.\nRep: What works well?",
  );
  const run = {
    id: "r",
    call_id: "c",
    rep_id: "b",
    kind: "canonical" as const,
    source_snapshot: { resolved_turns: turns },
  };
  const { sources } = retrieve(q, [run], [], false, false, [], new Map());
  const reply = evidenceFallback(q, sources.slice(0, 2), [], false, [run]);
  expect(reply.citations.map((x) => x.turn_id)).toEqual([0, 1, 3]);
  expect(reply.answer).toContain("What works well?");
  for (const bad of [
    { ...run, call_id: "other" },
    { ...run, id: "stale" },
    {
      ...run,
      source_snapshot: {
        resolved_turns: turns.map((t) => (t.turn_id === 3 ? { ...t, text: "Call 555-0100?" } : t)),
      },
    },
  ]) {
    expect(evidenceFallback(q, sources.slice(0, 2), [], false, [bad]).citations).toHaveLength(2);
  }
});
