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
it("does not import meeting topics from a profile, masked interval or unrelated turn", () => {
  const t = sourceTurns(
    null,
    "Rep: We have a scheduled meeting now.\nCustomer: No link arrived.\nRep: It's about software and services.",
  );
  const phrase = "The buyer needs access to a scheduled software and services meeting.";
  expect(scopeAssent(phrase, [0, 1], t)).toBe("The buyer needs access to a scheduled meeting.");
  expect(scopeAssent(phrase, [0, 1, 2], t)).toBe(phrase);
});
it("distinguishes requests from completed invitation acceptance on read and write", () => {
  const t = sourceTurns(
    null,
    "Rep: I'll send the invitation.\nCustomer: Send me a calendar invite and follow up later.",
  );
  const phrase = "The buyer accepted the invitation and requested a call.";
  const corrected = scopeAssent(phrase, [0, 1], t);
  expect(corrected).toBe("The buyer requested the invitation and a call.");
  expect(scopeAssent(corrected, [0, 1], t)).toBe(corrected);
  t[1].text = "I accepted the calendar invite and I need a call.";
  expect(scopeAssent(phrase, [0, 1], t)).toBe(phrase);
});
it("requires the buyer device preference in cited evidence", () => {
  const t = sourceTurns(null, "Rep: Can we call your mobile?\nCustomer: Call my cell.");
  const line = "The buyer agreed to someone calling their cell tomorrow.";
  expect(scopeAssent(line, [0], t)).toBe("The buyer agreed to someone calling them tomorrow.");
  expect(scopeAssent(line, [0, 1], t)).toBe(line);
});
it("does not carry the reason for turning down one time into a later change", () => {
  const t = sourceTurns(
    null,
    "Customer: I have a call at 8:00 so could we do 9:00?\nRep: We can offer 10:00.\nCustomer: That works.",
  );
  const claim = "The buyer agreed to 10:00, moving from 9:00 because of an 8:00 conflict.";
  expect(scopeAssent(claim, [0, 1, 2], t)).toBe("The buyer agreed to 10:00, moving from 9:00.");
  t[2].text = "Let's move from 9:00 to 10:00 because of an 8:00 conflict.";
  expect(scopeAssent(claim, [0, 1, 2], t)).toBe(claim);
  t[2].text = "It was not because of an 8:00 conflict that we moved from 9:00 to 10:00.";
  expect(scopeAssent(claim, [0, 1, 2], t)).toBe("The buyer agreed to 10:00, moving from 9:00.");
});
