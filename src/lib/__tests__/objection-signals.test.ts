import { expect, it } from "vitest";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import { conversationMoments } from "../../../supabase/functions/_shared/coaching/conversation-review";
import { isBuyerRefusal } from "../../../supabase/functions/_shared/coaching/refusal";

const turns = (...lines: string[]) => sourceTurns(null, lines.join("\n"));
const candidates = (...lines: string[]) =>
  conversationMoments(turns(...lines), []).get("objections")?.options ?? [];

it.each([
  ["I can't afford it.", "Are you between jobs right now?", "personalProbe"],
  ["It's not the right time.", "What else are you dealing with?", "personalProbe"],
  [
    "Please review what we already have in place.",
    "We offer additional benefits for your group.",
    "coverageCheck",
  ],
  [
    "It's disconcerting you don't know their pricing.",
    "I'm still learning this part of the role.",
    "credibility",
  ],
  [
    "The finance team will probably reject this.",
    "Which day next week would work best?",
    "approvalRisk",
  ],
  ["I see no reason to switch.", "We can give you a rebate each year.", "loyalty"],
  ["Only if it's substantially cheaper.", "Our line comes with a discount.", "conditionalPrice"],
])("pairs %s with the relevant response", (buyer, reply, rule) => {
  const options = candidates("Buyer: " + buyer, "Rep: " + reply);
  expect(options[0]).toMatchObject({ buyer: { turn_id: 0 }, rep: { turn_id: 1 }, rules: [rule] });
});

it("keeps the whole bridge across a price challenge and a follow-up", () => {
  const input = [
    "Rep: There might be savings here.",
    "Buyer: My current software is free, there's no cost.",
    "Rep: Okay.",
    "Buyer: What else is included?",
    "Rep: We offer a suite of products for small offices.",
  ];
  const option = candidates(...input)[0];
  expect(option.rules).toEqual(["existingCost"]);
  expect(option.between.map((t) => t.turn_id)).toEqual([2, 3]);
  const answered = [...input];
  answered[2] = "Rep: Savings would not apply in your case.";
  expect(candidates(...answered).some((o) => o.rules.includes("existingCost"))).toBe(false);
  const inputTurns = turns(...input);
  const dispute = {
    behavior_key: "clarification",
    observed: false,
    anchor: 1,
    coaching_canonical_disputes: [{ status: "open" }],
    evidence: { buyer: [inputTurns[1]], rep: [inputTurns[2]] },
  };
  expect(conversationMoments(inputTurns, [dispute]).has("objections")).toBe(false);
});

it("keeps a comparison invitation, without bridging an earlier substantive answer", () => {
  const input = [
    "Buyer: I'm not sure you can match the pricing and speed.",
    "Rep: Okay.",
    "Buyer: Maybe.",
    "Rep: If you want a quote.",
    "Buyer: Tell me if I'm wrong.",
    "Rep: Maybe there are additional charges for add-ons.",
  ];
  expect(candidates(...input)[0]).toMatchObject({
    buyer: { turn_id: 0 },
    rep: { turn_id: 5 },
    rules: ["costComparison"],
  });
  input[3] = "Rep: I can't verify the price or turnaround.";
  expect(candidates(...input).some((o) => o.rules.includes("costComparison"))).toBe(false);
});

it("distinguishes a clarification from the buyer's subsequent limit", () => {
  const t = turns(
    "Buyer: I'm not sure.",
    "Rep: Is it about the cost or timing?",
    "Buyer: It's not a good time.",
    "Rep: What else are you dealing with?",
  );
  const grade = {
    behavior_key: "clarification",
    observed: true,
    anchor: 0,
    coaching_canonical_disputes: [],
    evidence: { buyer: [t[0], t[2]], rep: [t[1]] },
  };
  expect(conversationMoments(t, [grade]).get("objections")?.buyer?.turn_id).toBe(2);
});

it("requires a factual correction after a provider question to resolve a bare no", () => {
  const a = [
    "Rep: Are you currently with a provider like ours?",
    "Buyer: No.",
    "Rep: Oh, okay.",
    "Buyer: We're with a different provider.",
  ];
  const b = ["Buyer: I see no reason to change.", "Rep: We could provide a rebate."];
  expect(candidates(...a, ...b)[0].rules).toContain("loyalty");
  expect(candidates(...a.slice(0, 3), ...b)).toEqual([]);
  expect(candidates("Rep: Can we continue?", ...a.slice(1), ...b)).toEqual([]);
  expect(candidates(...a, ...b, "Buyer: Don't contact me again.")).toEqual([]);
});

it("distinguishes workflow descriptions from contact refusal, even within one turn", () => {
  expect(isBuyerRefusal("We don't call it in anymore.")).toBe(false);
  expect(isBuyerRefusal("I don't call payroll in. Don't call me either.")).toBe(true);
  expect(isBuyerRefusal("Please do not call us again.")).toBe(true);
});

it.each([
  [
    "They already have enough experience on the field.",
    "That was quite a surprise in the playoffs.",
  ],
  ["I'm not happy with my account support.", "Who is your account rep at the moment?"],
  ["I'm already using a platform.", "Okay, got it, thank you."],
  ["We have to make an appointment.", "How about we schedule a meeting next week?"],
  ["I'm paying myself through the business.", "Yes, we talked about that last time."],
])("does not promote an unrelated exchange about %s", (buyer, rep) => {
  const t = turns("Buyer: " + buyer, "Rep: " + rep);
  const grade = {
    behavior_key: "clarification",
    observed: false,
    anchor: 0,
    coaching_canonical_disputes: [],
    evidence: { buyer: [t[0]], rep: [t[1]] },
  };
  expect(conversationMoments(t, [grade]).has("objections")).toBe(false);
});
