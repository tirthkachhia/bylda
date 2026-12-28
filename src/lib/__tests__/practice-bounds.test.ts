import { expect, it } from "vitest";
import { rehearsalConstraints } from "../../../supabase/functions/_shared/coaching/practice-bounds";
import { selectMethod } from "../../../supabase/functions/_shared/coaching/sales-methods";

it("distinguishes a referred contact from a buyer consulting their own adviser", () => {
  expect(selectMethod("You should speak with our accountant.", "discovery")?.id).toBe("relay");
  expect(selectMethod("I need to speak with my accountant.")?.id).not.toBe("relay");
  expect(selectMethod("I can forward this to the owner.", "discovery")?.id).toBe("relay");
});
it("accepts a new handoff detail but rejects a repeated message or a justification", () => {
  const plan = rehearsalConstraints("relay", ["I'll forward it to the director."]);
  const first = "The discussion covers monthly delivery schedules. Is this enough detail to share?";
  const when = "If they ask for more detail";
  expect(plan.rejects(first, when, "What should the note clarify?")).toBe(false);
  expect(plan.rejects(first, when, "Should the note say why the director runs the project?")).toBe(
    true,
  );
  expect(
    plan.rejects(
      first,
      when,
      "You can share that this covers monthly delivery schedules. Is that useful?",
    ),
  ).toBe(true);
  expect(
    plan.rejects("Could you pass on a summary?", when, "Would another outline be helpful?"),
  ).toBe(true);
});
it("keeps a previously stated support requirement and asks for an example instead", () => {
  const plan = rehearsalConstraints("budget", ["We get quick support, and that matters."]);
  expect(plan.cue).toContain("prompt support");
  const first = "How are you comparing prices?";
  const when = "If they mention getting help";
  expect(plan.rejects(first, when, "Which part of the support matters most to you?")).toBe(true);
  expect(plan.rejects(first, when, "How quickly do you need an answer from support?")).toBe(true);
  expect(plan.rejects(first, when, "When did a fast response make a difference?")).toBe(false);
});
it("does not accept invented buyer problems even if a hypothetical reply confirms one", () => {
  const invalid = rehearsalConstraints("budget", ["That price sounds high."]);
  const when = "If they say it happens twice a month";
  expect(
    invalid.rejects(
      "How often do you lose staff records?",
      when,
      "How do you restore those records?",
    ),
  ).toBe(true);
  expect(invalid.rejects("Where does the delay start?", when, "What is the impact?")).toBe(true);
  expect(
    rehearsalConstraints("impact", ["We often lose staff records."]).rejects(
      "How often do you lose staff records?",
      when,
      "How do you restore those records?",
    ),
  ).toBe(false);
});
it("checks each proposed day against the buyer's actual assent and leaves ambiguous dates alone", () => {
  const check = (cue: string, day: string) =>
    rehearsalConstraints("handoff", [cue]).rejects(
      day + " works for you. Which time zone should the invite use?",
      "If they give their time zone",
      "Who should send the invite?",
    );
  expect(check("Tuesday works for me. Please send an invite.", "Tuesday")).toBe(false);
  expect(check("Tuesday works for me. Please send an invite.", "Friday")).toBe(true);
  expect(check("Tuesday might work. Please send an invite.", "Tuesday")).toBe(true);
  expect(check("Tuesday doesn't work. Friday works.", "Tuesday")).toBe(true);
  expect(check("Tuesday doesn't work. Friday works.", "Friday")).toBe(false);
  expect(
    rehearsalConstraints("handoff", ["Could you send an invite?"]).rejects(
      "The meeting is booked. Which time zone should we use?",
      "If they confirm",
      "Who should send the invite?",
    ),
  ).toBe(true);
});
