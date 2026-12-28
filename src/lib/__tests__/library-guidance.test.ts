import { expect, it } from "vitest";
import {
  matchLibrary,
  type LibraryLesson,
} from "../../../supabase/functions/_shared/coaching/library-guidance";
import {
  libraryEntries,
  libraryRevision,
  librarySources,
} from "../../../supabase/functions/_shared/coaching/sales-library-data";
import { methods, safeNote } from "../../../supabase/functions/_shared/coaching/sales-methods";
const method = methods.find((m) => m.id === "budget")!;
const cue = "The cost would push us over budget.";
const lesson: LibraryLesson = {
  id: "test",
  methodIds: [method.id],
  sourceIds: [librarySources[0].id],
  cue: /budget/i,
  audience: "rep",
  promptHint: "Identify the point of comparison without suggesting an amount.",
  objective: "Test",
  title: "Test",
  drill: "Test",
  check: "Test",
  guardrail: "Test",
  topic: "Test",
  useWhen: "Test",
};
it("matches one bounded writer hint and isolates source metadata", () => {
  const match = matchLibrary(method, cue, [lesson, { ...lesson, id: "next" }]);
  expect(match).toEqual({
    receipt: { revision: libraryRevision, entryId: "test", sourceIds: [librarySources[0].id] },
    hint: lesson.promptHint,
  });
  expect(matchLibrary(method, "What is the cost?", [lesson])).toBeNull();
  expect(matchLibrary(method, "Not interested in your budget.", [lesson])).toBeNull();
  for (const patch of [
    { audience: "manager" as const },
    { methodIds: ["impact"] },
    { cue: undefined },
    { cue: /cost/gi },
    { promptHint: "a".repeat(261) },
    { sourceIds: [] },
    { sourceIds: ["missing"] },
    { promptHint: "Visit https://example.org" },
  ]) {
    expect(matchLibrary(method, cue, [{ ...lesson, ...patch }])).toBeNull();
  }
});
it("preserves a source trail and limits every guide to real methods", () => {
  expect(libraryRevision.trim().length).toBeGreaterThan(0);
  expect(new Set(libraryEntries.map((e) => e.id)).size).toBe(libraryEntries.length);
  expect(new Set(librarySources.map((e) => e.id)).size).toBe(librarySources.length);
  for (const s of librarySources) {
    const link = new URL(s.url);
    expect(link.protocol).toBe("https:");
    expect(link.username + link.password).toBe("");
  }
  for (const e of libraryEntries as readonly LibraryLesson[]) {
    expect(e.sourceIds.length).toBeGreaterThan(0);
    for (const id of e.sourceIds) expect(librarySources.some((s) => s.id === id)).toBe(true);
    for (const id of e.methodIds) expect(methods.some((m) => m.id === id)).toBe(true);
    if (e.audience === "manager") {
      expect(e.methodIds).toHaveLength(0);
      expect(e.cue).toBeUndefined();
      expect(e.promptHint).toBeUndefined();
    }
    if (e.promptHint) {
      expect(safeNote(e.promptHint)).toEqual(e.promptHint);
      expect(e.promptHint.length).toBeLessThanOrEqual(260);
      expect(e.promptHint).not.toMatch(/https?:|www\.|@/);
      expect(e.cue).toBeInstanceOf(RegExp);
    }
  }
});

it("requires a cue in buyer evidence before using the source trail, never merely the role play", async () => {
  const { sourceTurns } =
    await import("../../../supabase/functions/_shared/coaching/behavior-intelligence");
  const { tailorPractice } =
    await import("../../../supabase/functions/_shared/coaching/coaching-plan");
  const { emptySalesContext } =
    await import("../../../supabase/functions/_shared/coaching/sales-context");
  const { selectMethod } =
    await import("../../../supabase/functions/_shared/coaching/sales-methods");
  const scenario = "Can you show me a case study?";
  const context = {
    ...emptySalesContext,
    industry: "Operations",
    offer: "Workflow reviews",
    playbook: "Presentation: Let the buyer pick a comparison.",
  };
  const practice = {
    source: "buyer" as const,
    scenario,
    turn: 0,
    topic: "Fit",
    model: "test",
    check: "Check need",
    question: "What would you like to see?",
    when: "If they name an industry",
    follow: "What matters most there?",
    finding: {
      need: "Proof",
      coaching: "Answer the question",
      next: "No agreement",
      evidence: [0, 1],
    },
  };
  const sent: Record<string, unknown>[] = [];
  async function render(text: string) {
    return tailorPractice(
      sourceTurns(null, "Buyer: " + text + "\nRep: We offer a walkthrough."),
      practice,
      { version: 1, context },
      "",
      { focus: null, outcome: null },
      async (o) => {
        sent.push(JSON.parse(o.userPrompt!));
        return {
          model: "test",
          toolResult: {
            question: "Which result would be most useful to check?",
            when: "If they mention a result",
            follow: "What would make that result relevant to your team?",
          },
        } as never;
      },
    );
  }
  const picked = selectMethod(scenario)!;
  const match = matchLibrary(picked, scenario)!;
  expect(match).toBeTruthy();
  const supported = await render(scenario);
  expect(supported.method?.library).toEqual(match.receipt);
  expect(sent[0].practiceHint).toBe(match.hint);
  const json = JSON.stringify(sent[0]);
  expect(json).not.toMatch(/https?:|sourceIds|libraryRevision/);
  for (const row of librarySources) expect(json).not.toContain(row.description);
  const other = await render("Can you show me the screen?");
  expect(other.method?.library).toBeUndefined();
  expect(sent[1]).not.toHaveProperty("practiceHint");
});
it("shows relevant reading on an unchanged exercise without ever buying a rewrite for a book match", async () => {
  const { sourceTurns } =
    await import("../../../supabase/functions/_shared/coaching/behavior-intelligence");
  const { tailorPractice } =
    await import("../../../supabase/functions/_shared/coaching/coaching-plan");
  const scenario = "Why are you calling?";
  const exercise = {
    turn: 0,
    source: "buyer" as const,
    topic: "Opening",
    scenario,
    model: "reviewed",
    question: "Is this a topic you handle?",
    when: "If they agree",
    follow: "How does this come up?",
    check: "Explain the call",
    finding: { need: "Purpose", coaching: "Explain the reason", next: "None", evidence: [0] },
  };
  let calls = 0;
  const run = (extra: string, assigned = "") =>
    tailorPractice(
      sourceTurns(null, "Buyer: " + scenario + "\nRep: We review shipping.\nBuyer: " + extra),
      exercise,
      null,
      assigned,
      { focus: null, outcome: null },
      async () => {
        calls++;
        throw Error("unavailable");
      },
    );
  const related = await run("Okay.");
  expect(related.method?.library?.entryId).toBe("acq-origin-check");
  expect(related.method?.tailored).toBe(false);
  expect(related.question).toBe(exercise.question);
  for (const extra of [
    "Put me on your do-not-call list.",
    "No thanks.",
    "Only send information by email.",
    "Not ready yet.",
  ]) {
    expect((await run(extra)).method?.library).toBeUndefined();
  }
  expect(calls).toBe(0);
  const fallback = await run("Okay.", "Opening: State the reason for calling.");
  expect(calls).toBe(1);
  expect(fallback.method).toEqual(related.method);
  expect(fallback.question).toBe(exercise.question);
});
