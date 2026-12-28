import { expect, it } from "vitest";
import { acceptedCommitments } from "../../../supabase/functions/_shared/coaching/commitment-review";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { SupportContext } from "../../../supabase/functions/_shared/coaching/commitment-support";

function turns(...rows: [Evidence["speaker"], string][]): Evidence[] {
  return rows.map(([speaker, text], turn_id) => ({
    speaker,
    text,
    turn_id,
    start_s: null,
    end_s: null,
  }));
}
const meeting = "Meeting Friday at 3:30 p.m.";
const offer = "Which time works, 2:00 or 3:30?";
const reply = "3:30 works for me.";
const close =
  "I'll send the invite for Friday at 3:30 p.m. If you ever need to reschedule, use the link.";
const book = (a = offer, b = reply, c = close) => turns(["rep", a], ["customer", b], ["rep", c]);
function context(evidence: Evidence[], label = meeting): SupportContext {
  return {
    final: { label, verification: "transcript_observed", evidence },
    finalTurns: evidence.map((t) => t.turn_id),
  };
}
const receipt = { index: 0, proposal: 2, acceptance: 1 };
const evaluate = (s: Evidence[], ctx = context(s)) =>
  acceptedCommitments(s, [meeting], [receipt], ctx);
it("recovers an actual earlier choice and keeps the later recap as evidence", () => {
  expect(evaluate(book())).toEqual([
    { action: meeting, proposal: 0, acceptance: 1, supporting: [2] },
  ]);
});
it("requires an explicit choice from an attributed offer and a matching reviewed ending", () => {
  const s = book(),
    ctx = context(s);
  expect(acceptedCommitments(s, [meeting], [], ctx)).toEqual([]);
  expect(acceptedCommitments(s, [meeting], [receipt])).toEqual([]);
  expect(evaluate(s, { ...ctx, finalTurns: [1, 2] })).toEqual([]);
  expect(evaluate(s, { ...ctx, final: { ...ctx.final, verification: "rep_reported" } })).toEqual(
    [],
  );
  expect(evaluate(s, context(book(offer, reply, close + " edited")))).toEqual([]);
  for (const label of [
    "Meeting Friday at 3:30 a.m.",
    "Tentative Friday at 3:30",
    "Meeting Friday at 3:30 or 4:00",
    "Meeting Thursday at 3:30",
  ])
    expect(evaluate(s, context(s, label))).toEqual([]);
  for (const invalid of [
    book(offer, "OK"),
    book("Which works, 2:00 or 4:00?"),
    book("Which works, 2:00 or 3:30 am?"),
    book(offer, "3:30 works only if finance approves."),
    book(offer, reply, "I'll send the invite for Friday 3:30."),
    book("3:30 is unavailable, which other time works?"),
  ])
    expect(evaluate(invalid)).toEqual([]);
  for (const speaker of ["customer", "unknown"] as const)
    expect(evaluate([{ ...s[0], speaker }, ...s.slice(1)])).toEqual([]);
});
it("recognizes retractions and changes, including those after rescheduling instructions", () => {
  for (const change of [
    "Actually that slot is gone.",
    "We can't do Friday.",
    "Let's move it to Monday.",
    "Make it 3:30 a.m.",
    "Actually 4:30 works.",
  ])
    expect(evaluate(book(offer, reply, close + " " + change))).toEqual([]);
  const s = book();
  expect(evaluate([...s, { ...s[1], turn_id: 3, text: "Please cancel." }], context(s))).toEqual([]);
});
it("checks conditions added in the next turn even when a receipt was supplied", () => {
  const s = turns(
    ["rep", "I'll email you on Friday."],
    ["customer", "Friday works."],
    ["customer", "Only if finance approves."],
  );
  expect(acceptedCommitments(s, ["Email on Friday"], [{ ...receipt, proposal: 0 }])).toEqual([]);
});
it("allows the same update's delivery channel before assent, with both selected turns", () => {
  const action = "Rep to email an update within 24 hours.";
  const s = turns(
    ["rep", "I will send an update within 24 hours."],
    ["rep", "I'll send the update by email."],
    ["customer", "That's perfect."],
  );
  const test = (t: Evidence[], finalTurns = [0, 1, 2]) =>
    acceptedCommitments(t, [action], [{ index: 0, proposal: 0, acceptance: 2 }], {
      final: { label: "", verification: "unknown", evidence: [] },
      finalTurns,
    });
  expect(test(s)).toEqual([{ action, proposal: 0, acceptance: 2, supporting: [1] }]);
  expect(test(s, [0, 2])).toEqual([]);
  for (const text of [
    "I'll send a quote by email.",
    "I won't send the update by email.",
    "I might send an update via email.",
    "I'll send the update.",
  ])
    expect(test([s[0], { ...s[1], text }, s[2], { ...s[1], turn_id: 3 }])).toEqual([]);
});

it("keeps a reviewed callback day supplied immediately after the buyer authorizes the channel", () => {
  const action = "Call the office on Friday to speak with the director.";
  const agreed = turns(
    ["rep", "Should I call the office?"],
    ["customer", "You can call here."],
    ["customer", "She'll be here on Friday."],
  );
  const label = "Follow-up accepted: call the office Friday to reach the director.";
  const valid = context(agreed, label);
  const read = (s = agreed, ctx: SupportContext | undefined = valid, proposal = action) =>
    acceptedCommitments(s, [proposal], [{ index: 0, proposal: 0, acceptance: 1 }], ctx);
  expect(read()).toEqual([{ action, proposal: 0, acceptance: 1, supporting: [2] }]);
  expect(read(agreed, context(agreed, "No call agreed."))).toEqual([]);
  expect(read(agreed, context(agreed.slice(0, 2), label))).toEqual([]);
  expect(read(agreed, valid, action.replace("office", "store"))).toEqual([]);
  expect(read(agreed, valid, action.replace("director", "owner"))).toEqual([]);
  expect(read(agreed, valid, "Call the office on Friday at 9:00.")).toEqual([]);
  expect(read(agreed, valid, "Call the office on Friday for a confirmed appointment.")).toEqual([]);
  for (const change of [
    "Maybe she'll be here on Friday.",
    "She'll be here on Friday if she can.",
    "She'll be here on Monday.",
  ]) {
    const s = [...agreed.slice(0, 2), { ...agreed[2], text: change }];
    expect(read(s, context(s, label))).toEqual([]);
  }
  expect(read([...agreed, { ...agreed[0], turn_id: 3, text: "Actually, let's wait." }])).toEqual(
    [],
  );
});
