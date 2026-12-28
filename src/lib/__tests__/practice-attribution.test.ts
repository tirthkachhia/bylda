import { expect, it } from "vitest";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import { attributePractice } from "../../../supabase/functions/_shared/coaching/practice-attribution";
const request = "Do you support bulk import?";
const ask = "I'd need to check that. Which format are you using?";
const answer = (reply: string, tail = "", anchors = [0, 1], scenario = request, question = ask) => {
  const turns = sourceTurns(null, "Buyer: Do you guys support bulk import?\nRep: " + reply + tail);
  return attributePractice(turns, anchors, scenario, question).question;
};
it("retains a direct, cited answer to the exact service question", () => {
  expect(answer("Yes, um we do.")).toBe("Yes, we do. Which format are you using?");
});
it.each([
  "Yes, we do, but only on some plans.",
  "Usually.",
  "I think so.",
  "Yes.",
  "No, we don't.",
])("never expands an ambiguous or qualified answer %s", (text) => expect(answer(text)).toBe(ask));
it.each([
  "Actually, that is an add-on.",
  "I misspoke.",
  "We don't offer that anymore.",
  "Sorry, no.",
])("does not repeat an answer after a possible correction %s", (text) =>
  expect(answer("Yes, we do.", "\nRep: " + text)).toBe(ask),
);
it("requires both cited turns, one exact subject and an adjacent answer", () => {
  expect(answer("Yes, we do.", "", [0])).toBe(ask);
  expect(answer("Yes, we do.", "", [0, 1], "Do you support custom reports?")).toBe(ask);
  expect(
    answer("Hold on.", "\nBuyer: Do you support custom reports?\nRep: Yes, we do.", [0, 1, 2, 3]),
  ).toBe(ask);
  const specifics = "I'd need to confirm pricing. How many users?";
  expect(answer("Yes, we do.", "", [0, 1], request, specifics)).toBe(specifics);
});
const situation = "I'm busy with the migration, but you can call tomorrow. We have a vendor.";
function callback(buyer: string, scenario = situation) {
  const source = sourceTurns(null, "Rep: Are you busy with the migration?\nBuyer: " + buyer);
  return attributePractice(source, [0, 1], scenario, "What time works?").scenario;
}
it("drops a guessed cause without changing the permitted time or existing relationship", () => {
  expect(callback("You can call tomorrow. We have a vendor.")).toBe(
    "You can call tomorrow. We have a vendor.",
  );
  expect(callback("I'm finishing the migration. You can call tomorrow.")).toBe(situation);
});
it("doesn't detach a permission from its prerequisites or remove a refusal", () => {
  expect(callback("You can call tomorrow only if I email first.")).toBe(situation);
  const refusal = "I'm busy with the migration, but don't call tomorrow.";
  expect(callback("You can call later.", refusal)).toBe(refusal);
});

it("doesn't turn a seller's conditional into the buyer's reason for a later call", () => {
  const scenario = "I'm in a migration, and a later call would be better. We have a vendor.";
  const apply = (reply: string) =>
    attributePractice(
      sourceTurns(null, "Rep: If you're in a migration, maybe you're busy.\nBuyer: " + reply),
      [1],
      scenario,
      "What time works?",
    ).scenario;
  expect(apply("Go ahead and give a call back.")).toBe(
    "A later call would be better. We have a vendor.",
  );
  expect(apply("We're in a migration. You can call back.")).toBe(scenario);
  expect(apply("Only call back if I request it.")).toBe(scenario);
});
