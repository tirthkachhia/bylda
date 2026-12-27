import { describe, expect, it } from "vitest";
import {
  normalizeCanonical,
  reviewCanonical,
  type CanonicalObservation,
} from "../../../supabase/functions/_shared/coaching/canonical-behaviors";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import {
  provesSkill,
  verifiedSkills,
} from "../../../supabase/functions/_shared/coaching/script-model";

const turn = (turn_id: number, speaker: Evidence["speaker"], text: string): Evidence => ({
  turn_id,
  speaker,
  text,
  start_s: null,
  end_s: null,
});
const quote = (t: Evidence) => ({ turn_id: t.turn_id, quote: t.text });
const cue = turn(1, "customer", "The annual commitment worries me.");
const response = turn(2, "rep", "Which part of the agreement worries you?");
const item: CanonicalObservation = {
  anchor: 1,
  key: "clarification",
  observed: true,
  stage: "decision",
  opportunity: "A concern about terms.",
  explanation: "The rep asks for detail.",
  confidence: "high",
  context: [cue],
  buyer: [cue],
  rep: [response],
};

describe("skill-specific proof", () => {
  it.each([
    "Right?",
    "Got it.",
    "We offer a flexible plan.",
    "Can I show you the package?",
    "What time works for you?",
    "Does Thursday work?",
    "Am I speaking with the owner?",
  ])("a quote alone does not turn %s into clarification", (question) => {
    expect(provesSkill("clarification", [question], { question })).toBe(false);
  });
  it.each([
    "Is it the upfront cost or the term",
    "Tell me more about the delay",
    "Which part gives you pause?",
    "What would be manageable?",
  ])("preserves real requests, including unpunctuated speech: %s", (question) => {
    expect(provesSkill("clarification", [question], { question })).toBe(true);
  });
  it.each(["Got it.", "Understood.", "I hear you.", "Yeah, okay.", "That makes sense."])(
    "a generic %s cannot stand in for reflecting the specific concern",
    (reflection) => {
      expect(
        provesSkill("listening", [reflection, response.text], {
          question: response.text,
          reflection,
        }),
      ).toBe(false);
    },
  );
  it("accepts a concise understanding check only with specific reflection", () => {
    const reflection = "A year feels too long.";
    expect(
      provesSkill("listening", [reflection + " Is that right?"], {
        reflection,
        question: "Is that right?",
      }),
    ).toBe(true);
    expect(
      provesSkill("listening", [reflection + " We can help."], {
        reflection,
        question: "We can help.",
      }),
    ).toBe(false);
  });
  it("does not borrow proof from the rep's earlier question when the actual reply is a pitch", () => {
    const before = turn(0, "rep", "What is your main concern?");
    const after = turn(2, "rep", "Our plan is very popular.");
    const row = { ...item, rep: [before, after] };
    const review = {
      claim_id: "clarification:1",
      verdict: "supported",
      quotes: [before, cue, after].map(quote),
      question: before.text,
    };
    const reviewed = reviewCanonical([row], { reviews: [review] }, [before, cue, after]);
    expect(verifiedSkills(reviewed, { reviews: [review] })).toEqual([]);
  });
  it("keeps valid proof after the buyer's cue and does not turn missing proof into a miss", () => {
    const review = {
      claim_id: "clarification:1",
      verdict: "supported",
      quotes: [cue, response].map(quote),
      question: response.text,
    };
    expect(verifiedSkills([item], { reviews: [review] })).toEqual([item]);
    expect(verifiedSkills([item], { reviews: [{ ...review, verdict: "contradicted" }] })).toEqual(
      [],
    );
    expect(
      verifiedSkills([item], {
        reviews: [{ ...review, quotes: [quote(cue), { turn_id: 2, quote: "invented text" }] }],
      }),
    ).toEqual([]);
  });
});
describe("next-step timing", () => {
  const review = (
    answers: string[],
    offer = "Could we meet Thursday at 2:30 p.m.?",
    selected = 0,
  ) => {
    const rep = turn(1, "rep", offer);
    const replies = answers.map((text, i) => turn(i + 2, "customer", text));
    const next = {
      ...item,
      key: "next-step" as const,
      rep: [rep],
      context: [rep],
      buyer: [replies[selected]],
    };
    return reviewCanonical(
      [next],
      {
        reviews: [
          {
            claim_id: "next-step:1",
            verdict: "supported",
            quotes: [rep, replies[selected]].map(quote),
          },
        ],
      },
      [rep, ...replies],
    );
  };
  it.each(["Thursday works, 3:30.", "Thursday works at 2:30 a.m.", "Thursday works at 2:30am."])(
    "withholds a different time: %s",
    (answer) => {
      expect(review([answer])).toEqual([]);
    },
  );
  it("includes a separately transcribed condition or counteroffer in the acceptance check", () => {
    expect(review(["Thursday works.", "If finance approves."])).toEqual([]);
    expect(review(["Thursday works.", "Actually, can we do Friday instead?"])).toEqual([]);
  });
  it("retains a matched commitment followed by a new question", () => {
    expect(review(["Thursday works at 2:30 pm.", "What should I bring?"])).toHaveLength(1);
    expect(review(["Thursday works at 2:30p.m.", "What about the cost?"])).toHaveLength(1);
  });
  it("allows a concise acceptance of a single proposal", () => {
    expect(review(["That works."])).toHaveLength(1);
    expect(review(["That works."], "Would 10:00 work?")).toHaveLength(1);
    expect(review(["Can we do Friday?", "That works."], undefined, 1)).toEqual([]);
    expect(review(["That works."], "Can you hear me?")).toEqual([]);
    expect(review(["That works.", "Actually, let's do Friday."])).toEqual([]);
    expect(review(["Thursday works at 2:30a.m."])).toEqual([]);
  });
  const options = "I have a 10:00, 10:30, and an 11:00.";
  it("credits a buyer selecting one offered time", () => {
    expect(review(["We can do 10:00."], options)).toHaveLength(1);
    expect(review(["I can do 10:30."], options)).toHaveLength(1);
    expect(review(["We can do 10:00."], "The recording ended at 10:00.")).toEqual([]);
  });
  it.each([
    ["We can do 10:15."],
    ["We can do 10:00 if finance approves."],
    ["We can do 10:00.", "Pending approval."],
    ["We can do 10:00.", "Actually, how about 12:30?"],
    ["We can do 10:00.", "Scratch that."],
    ["We can do 10:00 or 10:30."],
    ["That works."],
  ])("withholds ambiguous, changed or conditional selections (%s)", (...answers) => {
    expect(review(answers, options)).toEqual([]);
  });
});
describe("source integrity", () => {
  it("rejects conflicting coverage claims, duplicate source IDs and missing owned turns", () => {
    const raw = {
      complete: true,
      first_owned_turn_id: 1,
      last_owned_turn_id: 2,
      inspected_turn_count: 2,
      opportunities: [],
    };
    expect(() =>
      normalizeCanonical({ ...raw, covered_turn_ids: [1] }, [cue, response], [1, 2]),
    ).toThrow();
    expect(() => normalizeCanonical(raw, [cue, response, cue], [1, 2])).toThrow();
    expect(() => normalizeCanonical(raw, [cue], [1, 2])).toThrow();
  });
  it("keeps an out-of-vocabulary stage out of the ontology", () => {
    const raw = {
      complete: true,
      covered_turn_ids: [1, 2],
      opportunities: [
        {
          ...item,
          stage: "won",
          eligible: true,
          context_turn_ids: [1],
          rep_turn_ids: [2],
          buyer_turn_ids: [1],
        },
      ],
    };
    expect(normalizeCanonical(raw, [cue, response], [1, 2]).observations[0].stage).toBe("unknown");
  });
  it("cannot use a one-character anchor while citing a different well-formed buyer turn", () => {
    const second = turn(3, "customer", "The length of the contract.");
    const observation = { ...item, buyer: [cue, second] };
    expect(
      reviewCanonical(
        [observation],
        {
          reviews: [
            {
              claim_id: "clarification:1",
              verdict: "supported",
              quotes: [{ turn_id: 1, quote: "T" }, quote(response), quote(second)],
            },
          ],
        },
        [cue, response, second],
      ),
    ).toEqual([]);
  });
  it.each(["What is the price?", "How much is it?", "Can you give me a quote?"])(
    "a factual request alone is not an objection: %s",
    (text) => {
      const price = { ...cue, text };
      const row = { ...item, observed: false, context: [price], buyer: [price] };
      expect(
        reviewCanonical(
          [row],
          {
            reviews: [
              {
                claim_id: "clarification:1",
                verdict: "supported",
                quotes: [price, response].map(quote),
              },
            ],
          },
          [price, response],
        ),
      ).toEqual([]);
    },
  );
  it("retains a real concern alongside a price request", () => {
    const price = { ...cue, text: "This might exceed our budget. How much is it?" };
    const row = { ...item, context: [price], buyer: [price] };
    expect(
      reviewCanonical(
        [row],
        {
          reviews: [
            {
              claim_id: "clarification:1",
              verdict: "supported",
              quotes: [price, response].map(quote),
            },
          ],
        },
        [price, response],
      ),
    ).toEqual([row]);
  });
});
