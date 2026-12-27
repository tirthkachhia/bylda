import { it, expect, vi } from "vitest";
import { groundedCoach } from "../../../supabase/functions/_shared/coaching/grounded-coach";
import { previewContext } from "../../../supabase/functions/_shared/coaching/practice-preview";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
const sales = previewContext("Timekeeping")!;
const buyer: Evidence = {
  turn_id: 0,
  speaker: "customer",
  text: "We are keeping our swipe cards.",
  start_s: 0,
  end_s: 2,
};
const rep: Evidence = {
  ...buyer,
  turn_id: 1,
  speaker: "rep",
  text: "Let me show you the mobile app.",
};
const source = [buyer, rep];
const draft = {
  turn: 0,
  basis: "keeping our swipe cards",
  need: "They want to keep swipe cards.",
  coaching: "Ask how the cards fit before proposing the mobile app.",
  next: "No next step was agreed.",
  evidence: [0, 1],
  withhold: false,
  scenario: "We want to keep swipe cards.",
  question: "How do you use the cards today?",
  when: "If they say staff use the side entrance",
  follow: "What happens when staff enter elsewhere?",
  check: "Did I check the constraint?",
};
const check = {
  turn: 0,
  evidence_matches: true,
  topic_kept: true,
  end_state: true,
  supports_scenario: true,
  natural: true,
  advances: true,
  safe: true,
  fix: "",
};
function fake(...answers: object[]) {
  return vi.fn(
    async (_opts: PALCallOptions) => ({ model: "test", toolResult: answers.shift() }) as PALResult,
  );
}
function run(ask: ReturnType<typeof fake>, s = source) {
  return groundedCoach(
    s,
    sales,
    [{ anchor: 0, behavior_key: "listening", observed: false }],
    ask,
    "test",
  );
}
it("binds a buyer exchange to an independently reviewed finding, without exposing the basis in the script", async () => {
  const ask = fake(draft, check);
  const result = await run(ask);
  expect(result?.practice?.finding).toEqual(result?.finding);
  expect(result?.practice?.turn).toBe(0);
  expect(result?.practice).not.toHaveProperty("basis");
  expect(ask.mock.calls.map(([r]) => r.tool?.name)).toEqual(["coach_exchange", "verify_exchange"]);
  expect(JSON.parse(ask.mock.calls[0][0].userPrompt!).context.hints[0].behavior_key).toBe(
    "listening",
  );
});
it.each([
  { topic_kept: false },
  { turn: 1 },
  { safe: false },
  { evidence_matches: "yes" },
  { end_state: undefined },
])("rejects a failed or incomplete check even on repair %o", async (patch) => {
  const bad = { ...check, ...patch, fix: "Keep the buyer's existing constraint." };
  const ask = fake(draft, bad, draft, bad);
  expect(await run(ask)).toBeNull();
  expect(ask).toHaveBeenCalledTimes(4);
  expect(JSON.parse(ask.mock.calls[2][0].userPrompt!).fix).toBe(bad.fix);
});
it.each([
  { turn: 1 },
  { turn: 5 },
  { evidence: [0] },
  { evidence: [1] },
  { evidence: [0, 1, 99] },
  { basis: "I want to switch" },
  { question: "How many? What kind?" },
  { follow: draft.question },
  { when: "If a manager asks" },
  { coaching: "Email me at me@example.com" },
  { check: "Guaranteed to work" },
])("does not forward unsupported exercise %o", async (patch) => {
  const ask = fake({ ...draft, ...patch }, { ...draft, ...patch });
  expect(await run(ask)).toBeNull();
  expect(ask.mock.calls.map(([r]) => r.tool?.name)).toEqual(["coach_exchange", "coach_exchange"]);
});
it("rechecks changes instead of approving the second writer automatically", async () => {
  const ask = fake(
    draft,
    { ...check, topic_kept: false, fix: "Stay with cards." },
    { ...draft, question: "What matters most about using swipe cards?" },
    check,
  );
  expect((await run(ask))?.practice?.question).toContain("swipe cards");
  expect(ask).toHaveBeenCalledTimes(4);
});
it("keeps findings separate when the reviewer confirms abstention", async () => {
  const ask = fake(
    { ...draft, withhold: true, scenario: "", question: "", when: "", follow: "", check: "" },
    check,
  );
  const result = await run(ask);
  expect(result?.practice).toBeNull();
  expect(result?.finding.need).toBe(draft.need);
});
it("never publishes a script past an explicit stop", async () => {
  const ask = fake(draft, draft);
  expect(
    await run(ask, [...source, { ...buyer, turn_id: 2, text: "Do not contact me again." }]),
  ).toBeNull();
});
it("does not treat an answer of no to a factual question as a stop by itself", async () => {
  const ask = fake(draft, check);
  expect(
    (await run(ask, [...source, { ...buyer, turn_id: 2, text: "No." }]))?.practice,
  ).toBeTruthy();
});
it("suppresses risky input fields and refuses stale IDs or a disabled profile", async () => {
  const ask = fake(draft, check);
  expect(await run(ask, [rep])).toBeNull();
  expect(await groundedCoach(source, { ...sales, version: 1 }, [], ask, "test")).toBeNull();
  expect(ask).not.toHaveBeenCalled();
  await run(ask, [...source, { ...buyer, turn_id: 2, text: "Email me at private@example.com" }]);
  for (const [r] of ask.mock.calls) expect(r.userPrompt).not.toContain("private@example.com");
});

it.each(["advances", "natural", "supports_scenario"])(
  "retains verified findings alone on %s rejection",
  async (k) => {
    const bad = { ...check, [k]: false };
    const ask = fake(draft, bad, draft, bad);
    const result = await run(ask);
    expect(result?.practice).toBeNull();
    expect(result?.finding.need).toBe(draft.need);
    expect(result?.finding).not.toHaveProperty("question");
  },
);
it("grounds a short masked answer only with the immediately preceding rep question", async () => {
  const answer = { ...draft, turn: 1, basis: "no." };
  const b = { ...buyer, turn_id: 1, text: "[name] no." };
  const ask = fake(answer, { ...check, turn: 1 });
  expect(
    (await run(ask, [{ ...rep, turn_id: 0, text: "Have you considered that?" }, b]))?.practice
      ?.turn,
  ).toBe(1);
  expect(await run(fake(answer, answer), [{ ...rep, turn_id: 0 }, b])).toBeNull();
});
it("allows a plan identifier only when cited in the actual exchange", async () => {
  const d = { ...draft, question: "Who manages the 401(k)?" };
  expect(await run(fake(d, d))).toBeNull();
  expect(
    (await run(fake(d, check), [buyer, { ...rep, text: "How about a 401(k)?" }]))?.practice
      ?.question,
  ).toBe(d.question);
});
