import {
  routingOnly,
  verifiedPairs,
} from "../../../supabase/functions/_shared/coaching/progressive-coach";
import { expect, it } from "vitest";
import {
  acceptedCommitments,
  proposedActions,
  reviewCommitments,
} from "../../../supabase/functions/_shared/coaching/commitment-review";
import {
  alternatePath,
  groundedChannel,
} from "../../../supabase/functions/_shared/coaching/progressive-coach";
import { evidenceReviewTool } from "../../../supabase/functions/_shared/coaching/evidence-review";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
const turns = (a: string, b: string, c = "Thank you"): Evidence[] =>
  [a, b, c].map((text, turn_id) => ({
    text,
    turn_id,
    speaker: turn_id === 0 ? "rep" : "customer",
    start_s: null,
    end_s: null,
  }));
const source = turns("I'll email you the details Friday.", "Friday works for me.");
const receipt = { index: 0, proposal: 0, acceptance: 1 };
const actions = ["Rep to email details Friday."];
it("uses the original candidate and two source turns even when the reviewer tries to replace the action", () => {
  expect(acceptedCommitments(source, actions, [{ ...receipt, action: "Buy now" }])).toEqual([
    { action: actions[0], proposal: 0, acceptance: 1 },
  ]);
  expect(acceptedCommitments(source, actions, [receipt, receipt])).toEqual([]);
  for (const bad of [
    { acceptance: 3 },
    { proposal: 1, acceptance: 2 },
    { proposal: 2 },
    { index: -1 },
    { acceptance: "1" },
  ])
    expect(acceptedCommitments(source, actions, [{ ...receipt, ...bad }])).toEqual([]);
});
it("keeps proposals, counteroffers, unsupported external claims and cancellations out of agreed steps", () => {
  for (const answer of [
    "[name].",
    "Sure.",
    "Not Friday.",
    "If you can make it around 3:00, that's fine.",
    "How about Monday?",
  ]) {
    expect(acceptedCommitments(turns(source[0].text, answer), actions, [receipt])).toEqual([]);
  }
  expect(
    acceptedCommitments(turns(source[0].text, source[1].text, "Please cancel."), actions, [
      receipt,
    ]),
  ).toEqual([]);
  for (const action of [
    "Send a quote Friday.",
    "Email Friday at 10:30.",
    "Send invoice Friday.",
    "Buyer paid Friday.",
    "Email Friday the 24th.",
  ])
    expect(acceptedCommitments(source, [action], [receipt])).toEqual([]);
});
it("checks commitments in the existing proof call and never sends an unscreened proposal", () => {
  const opts = { userPrompt: '{"claims":[]}', systemPrompt: "Evidence", tool: evidenceReviewTool };
  const candidates = proposedActions({
    next_steps_extracted: [actions[0], actions[0], "use my password", null],
  });
  expect(candidates).toEqual(actions);
  expect(reviewCommitments(opts, [])).toBe(opts);
  const out = reviewCommitments(opts, candidates);
  expect(out.tool?.name).toBe(opts.tool.name);
  expect(out.tool?.parameters.required).toEqual(["reviews", "receipts"]);
  expect(opts.tool.parameters.required).toEqual(["reviews"]);
});
it("preserves schedules without inventing a video agreement", () => {
  const text = "A video meeting on Friday.";
  expect(groundedChannel(text, source)).toBe("A meeting on Friday.");
  expect(
    groundedChannel(text, turns("You can join on your phone or laptop.", "That's fine.")),
  ).toBe("A remote meeting on Friday.");
  expect(groundedChannel(text, turns("Video meeting Friday?", "That's fine."))).toBe(text);
});
it("does not publish an alternate for a withheld or repeated script", () => {
  const card = {
    question: "When?",
    when: "If they say Friday",
    follow: "What time?",
    scenario: "I am busy.",
    need: "",
    next: "",
    coaching: "",
    evidence: [1],
  };
  const alternate = { when: "If they say next month", follow: "Which week?" };
  expect(alternatePath(alternate, card)).toEqual(alternate);
  expect(alternatePath({ ...alternate, follow: "WHAT time?" }, card)).toBeUndefined();
  expect(alternatePath(alternate, { ...card, question: "" })).toBeUndefined();
});

it("normalizes unambiguous signs without inventing credit for unsigned pairs", () => {
  expect(
    verifiedPairs([
      { mark: "D+1/2" },
      { mark: "L4/3-" },
      { mark: "D7/8" },
      { mark: "C+6/5-" },
      null,
    ]),
  ).toEqual([{ mark: "D+1/2" }, { mark: "L-4/3" }]);
  expect(routingOnly("Is she usually in by like 10:00?")).toBe(true);
  expect(routingOnly("Who is your main contact?")).toBe(true);
  expect(routingOnly("Should I just call the office?")).toBe(true);
  expect(routingOnly("Who runs the payroll process today?")).toBe(false);
});

it("doesn't treat a string of courtesy phrases as acceptance", () => {
  const thanks = "Okay. All right, I appreciate that, [name]. Thank you.";
  expect(acceptedCommitments(turns(source[0].text, thanks), actions, [receipt])).toEqual([]);
  expect(
    acceptedCommitments(turns(source[0].text, "Friday works. " + thanks), actions, [receipt]),
  ).toHaveLength(1);
});
