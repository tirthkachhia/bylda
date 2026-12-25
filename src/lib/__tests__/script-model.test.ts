import { it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  verifiedSkills,
  behaviorProof,
  scriptPrompt,
  scriptRevision,
  draftScripts,
  attachScripts,
  suggestedScript,
  validateReply,
} from "../../../supabase/functions/_shared/coaching/script-model";
import { practiceExchange } from "../../../supabase/functions/_shared/coaching/practice-script";
import type { CanonicalObservation } from "../../../supabase/functions/_shared/coaching/canonical-behaviors";
import {
  normalizeAskAnswer,
  reviewedAnswer,
} from "../../../supabase/functions/_shared/coaching/ask-evidence";
import { buildCanonicalBrief } from "../../../supabase/functions/_shared/coaching/canonical-brief";
import { practiceFor, type Moment } from "../bylda-v2/focus-review";
import { coachingFor } from "../bylda-v2/coaching";
import type { CanonicalObservation as Event } from "../bylda-v2/canonical";
import type { PALResult } from "../../../supabase/functions/_shared/pal/types";

const cue = {
  turn_id: 1,
  speaker: "customer" as const,
  text: "We still record time on paper.",
  start_s: 1,
  end_s: 4,
};
const rep = { ...cue, speaker: "rep" as const, turn_id: 2, text: "We can save you money." };
const after = { ...cue, turn_id: 3, text: "I wasn't expecting installation costs." };
const example: CanonicalObservation = {
  anchor: 1,
  key: "listening",
  stage: "discovery",
  observed: false,
  opportunity: "Manual process",
  explanation: "The rep pitches before checking the workflow.",
  confidence: "high",
  rep: [rep],
  buyer: [cue, after],
  context: [cue],
};
const reply = {
  basis: "record time on paper",
  line: "So you’re tracking hours by hand. Is that right?",
  when: "If they confirm",
  follow: "How do you collect the sheets?",
};
const draft = {
  ...reply,
  cue_id: 1,
  response_id: 2,
  skill: "listening",
  revision: scriptRevision,
  model: "example-model",
};
const accepted = {
  claim_id: "listening:1",
  verdict: "supported",
  script_supported: true,
  quotes: [cue, rep].map((t) => ({ turn_id: t.turn_id, quote: t.text })),
};
const valid = new Map([["listening:1", draft as typeof draft & { skill: "listening" }]]);
it("uses the same prompt contract for the local adapter and the hosted writer", () => {
  expect(readFileSync("scripts/coaching-model/prompt.txt", "utf8").trim()).toBe(scriptPrompt);
});
it("isolates each buyer cue, bounds cost and never passes later transcript or model opinions to the writer", async () => {
  const ask = vi.fn(async () => ({ toolResult: reply, model: "fixture" }) as unknown as PALResult);
  const output = await draftScripts(
    [example, { ...example, anchor: 4 }, { ...example, anchor: 5 }],
    ask,
    "model",
  );
  expect(output.size).toBe(2);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask).toHaveBeenCalledWith(
    expect.objectContaining({
      systemPrompt: scriptPrompt,
      userPrompt: JSON.stringify({ skill: "listening", cue: cue.text }),
    }),
  );
});
it.each([
  "Please stop calling me.",
  "My account number is 55555555.",
  "I’m too busy.",
  "How much is it?",
  "Please let me review the contract.",
])("skips the writer for protected cue %s", async (text) => {
  const ask = vi.fn();
  await draftScripts([{ ...example, context: [], buyer: [{ ...cue, text }] }], ask, "model");
  expect(ask).not.toHaveBeenCalled();
});
it.each([
  null,
  {},
  { basis: "installation costs" },
  { follow: reply.line },
  { line: "We guarantee approval." },
  { line: "You save $500." },
  { when: "Just do it" },
  { follow: "Email me at rep@acme.com?" },
  { line: "Hi [name]" },
  { line: "x".repeat(182) },
])("withholds malformed, speculative or unsafe drafts", (patch) => {
  expect(
    validateReply(patch && Object.keys(patch).length ? { ...reply, ...patch } : patch, cue),
  ).toBeNull();
});
it("can retain a behavior when drafting fails or independent verification declines the script", async () => {
  expect(
    (
      await draftScripts(
        [example],
        async () => {
          throw Error("unavailable");
        },
        "m",
      )
    ).size,
  ).toBe(0);
  for (const reviews of [
    [],
    [accepted, accepted],
    [{ ...accepted, quotes: accepted.quotes.slice(1) }],
    [{ ...accepted, quotes: [accepted.quotes[0], { turn_id: 2, quote: "invented" }] }],
    [{ ...accepted, script_supported: false }],
    [{ ...accepted, claim_id: "listening:3" }],
    [{ ...accepted, verdict: "contradicted" }],
  ]) {
    expect(attachScripts([example], valid, { reviews })).toEqual([example]);
  }
});
it("binds reviewed scripts to the original pair across call review, rehearsal and reports", () => {
  const [approved] = attachScripts([example], valid, { reviews: [accepted] });
  expect(approved).toHaveProperty("script", draft);
  const evidence = { ...example, script: draft };
  const event = {
    behavior_key: "listening" as const,
    evidence,
    id: "event",
    anchor: 1,
    run_id: "run",
    call_id: "call",
    observed: false,
  };
  expect(coachingFor(event as unknown as Event).script?.line).toBe(reply.line);
  expect(practiceFor({ evidence } as unknown as Moment, "listening")?.suggestion).toBe(reply.line);
  expect(buildCanonicalBrief([event])?.drill.line_to_practice).toBe(reply.line);
  for (const patch of [
    { skill: "discovery" },
    { response_id: 6 },
    { cue_id: 9 },
    { revision: "old" },
    { basis: "not said" },
  ]) {
    expect(
      suggestedScript(
        "listening",
        practiceExchange({ ...evidence, script: { ...draft, ...patch } }),
      )?.line,
    ).not.toBe(reply.line);
  }
  expect(
    suggestedScript(
      "listening",
      practiceExchange({ ...evidence, buyer: [cue, { ...after, text: "No thanks." }] }),
    )?.stop,
  ).toBe(true);
});
it("verifies every Ask claim against its own references", () => {
  const sources = [cue, rep].map((t) => ({
    ...t,
    id: String(t.turn_id),
    call_id: "c",
    run_id: "r",
  }));
  const answer = normalizeAskAnswer(
    {
      segments: [
        { text: "Paper timekeeping.", source_ids: ["1"] },
        { text: "Rep pitches.", source_ids: ["2"] },
      ],
    },
    sources,
  )!;
  const reviews = sources.map((t, i) => ({
    claim_id: "answer-" + i,
    verdict: "supported",
    quotes: [{ turn_id: t.turn_id, quote: t.text }],
  }));
  expect(reviewedAnswer(answer, { reviews })).toBe(true);
  for (const changed of [
    reviews.slice(0, 1),
    [reviews[0], reviews[0]],
    [reviews[0], { ...reviews[1], quotes: reviews[0].quotes }],
    [reviews[0], { ...reviews[1], quotes: [{ turn_id: 2, quote: "We" }] }],
  ])
    expect(reviewedAnswer(answer, { reviews: changed })).toBe(false);
  expect(
    normalizeAskAnswer({ segments: [{ text: "Forged [2]", source_ids: ["1"] }] }, sources),
  ).toBeNull();
});

it("requires rep evidence for the specific check and reflection and never converts uncertainty into a miss", () => {
  expect(readFileSync("scripts/coaching-model/proof.txt", "utf8").trim()).toBe(behaviorProof);
  const reflection = "You track time by hand.";
  const question = "Did I understand that correctly?";
  const item = { ...example, observed: true, rep: [{ ...rep, text: reflection + " " + question }] };
  const proof = {
    ...accepted,
    reflection,
    question,
    quotes: [{ turn_id: rep.turn_id, quote: reflection }],
  };
  const check = (review: unknown) => verifiedSkills([item], { reviews: [review] });
  expect(check(proof)).toEqual([item]);
  for (const patch of [
    { reflection: undefined },
    { question: reflection },
    { question: cue.text },
    { quotes: [{ turn_id: cue.turn_id, quote: cue.text }] },
  ]) {
    expect(check({ ...proof, ...patch })).toEqual([]);
  }
  const clarify = { ...item, key: "clarification" as const };
  expect(
    verifiedSkills([clarify], {
      reviews: [{ ...proof, claim_id: "clarification:1", reflection: undefined }],
    }),
  ).toEqual([clarify]);
  expect(verifiedSkills([clarify], { reviews: [] })).toEqual([]);
  expect(verifiedSkills([example], { reviews: [accepted] })).toEqual([example]);
});

it("withholds unsupported discovery positives without converting them into misses", () => {
  const item = { ...example, key: "discovery" as const, observed: true };
  const check = (text: string, question?: string, turn_id = rep.turn_id) =>
    verifiedSkills([{ ...item, rep: [{ ...rep, text }] }], {
      reviews: [
        { ...accepted, claim_id: "discovery:1", question, quotes: [{ turn_id, quote: text }] },
      ],
    });
  for (const text of [
    "Okay, got it.",
    "Yeah, right?",
    "We can save you money.",
    "Can I show you a demo?",
    "Does Thursday work?",
    "What time works for you?",
    "Am I speaking with the owner?",
  ])
    expect(check(text, text)).toHaveLength(0);
  const real = "Walk me through how the team records time";
  expect(check(real, real)).toHaveLength(1);
  expect(check("Why now", "Why now")).toHaveLength(1);
  expect(check(real)).toHaveLength(0);
  expect(check(real, real, cue.turn_id)).toHaveLength(0);
  expect(check(real, "How is time recorded?")).toHaveLength(0);
  expect(verifiedSkills([{ ...item, observed: false }], { reviews: [] })).toHaveLength(1);
});
