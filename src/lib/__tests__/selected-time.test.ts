import { expect, it } from "vitest";
import { selectedTime } from "../../../supabase/functions/_shared/coaching/selected-time";
import { scopeAssent } from "../../../supabase/functions/_shared/coaching/assent-scope";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
const seed = [
  "Customer: Friday the 7th?",
  "Rep: That's correct.",
  "Customer: Sounds good.",
  "Rep: I have 9:30 or 11:00.",
  "Customer: Let's do 9:30.",
];
const check = (lines: string[], ids = [0, 1, 2], visible = [0, 1, 2, 3, 4, 5]) =>
  selectedTime(
    "Customer accepted Friday the 7th at 9:30 a.m.; agent confirmed the address.",
    ids,
    sourceTurns(null, lines.join("\n")),
    new Set(visible),
  );
it("recovers only the accepted slot, keeping uncited details out", () => {
  expect(check([...seed, "Rep: See you Friday at 9:30."])).toEqual({
    text: "The buyer chose 9:30 from the times offered for Friday the 7th.",
    evidence: [0, 1, 2, 3, 4],
  });
});
it.each([
  "Customer: Actually Monday instead.",
  "Rep: Let's cancel.",
  "Rep: Can we do 10:00?",
  "Customer: Only if my boss approves.",
  "Customer: Do not call me.",
  "Customer: Sorry, I am unavailable.",
  "Customer: Saturday works better.",
  "Rep: Friday the 14th at 9:30.",
  "Rep: The appointment is tentative.",
])("rejects later conflict %s", (end) => expect(check([...seed, end])).toBeUndefined());
it.each([
  "Customer: We can do 11:00.",
  "Customer: Maybe 9:30?",
  "Rep: Let's do 9:30.",
  "Customer: 9:30 if I can.",
  "Customer: [contact exchange]",
])("requires exact buyer selection %s", (reply) =>
  expect(check([...seed.slice(0, -1), reply])).toBeUndefined(),
);
it("requires visible offer, selection and complete cited day agreement", () => {
  expect(check(seed.slice(0, 4))).toBeUndefined();
  expect(check(seed, [0, 1, 2], [0, 1, 2, 4])).toBeUndefined();
  expect(check(seed, [0, 2])).toBeUndefined();
  expect(check([...seed.slice(0, 3), "Rep: I have 9:00 or 11:00.", seed[4]])).toBeUndefined();
});
it("preserves confirmed scheduling without inferring a format from assent to alternatives", () => {
  const turns = sourceTurns(
    null,
    "Customer: Monday at 3:00 works.\nRep: I can do video or a phone call.\nCustomer: Sure.",
  );
  const s =
    "The seller will arrange a video call; the customer accepted that format for Monday at 3:00.";
  expect(scopeAssent(s, [0, 1, 2], turns)).toBe(
    "The seller will arrange a call; the customer agreed to meet on Monday at 3:00.",
  );
  turns[2].text = "Video please.";
  expect(scopeAssent(s, [0, 1, 2], turns)).toBe(s);
});
