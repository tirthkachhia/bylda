import { it, expect, vi } from "vitest";
import { acceptedAppointment } from "../../../supabase/functions/_shared/coaching/appointment";
import {
  jointCoach,
  jointCoachRevision,
} from "../../../supabase/functions/_shared/coaching/joint-coach";
import { currentPacket } from "../../../supabase/functions/_shared/coaching/terra-route";
import { pilotModel } from "../../../supabase/functions/_shared/pal/coaching-responses";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
function turn(turn_id: number, speaker: Evidence["speaker"], text: string): Evidence {
  return { turn_id, speaker, text, start_s: null, end_s: null };
}
const cedar = [
  turn(0, "rep", "Hi, this is Lisa with Cedar Dispatch. How do you handle late deliveries?"),
  turn(1, "customer", "Our drivers call the office, and we have to type each change twice."),
  turn(2, "rep", "How much time does that take each week?"),
  turn(3, "customer", "About three hours. Can you show me how the export works?"),
  turn(4, "rep", "Yes. Would Tuesday at ten work for a quick demo?"),
  turn(5, "customer", "Actually, Tuesday is full. Let's do Thursday at two Eastern instead."),
  turn(6, "rep", "Thursday at two Eastern. I'll show you the export then."),
  turn(7, "customer", "That works for me. Thanks."),
];
const maple = [
  turn(0, "rep", "Hello, this is Liz from Maple Scheduling. How do you handle schedule changes?"),
  turn(1, "customer", "We post a paper list. People miss updates and call the office."),
  turn(2, "rep", "How often does that happen?"),
  turn(3, "customer", "Every Friday. Can we talk about the mobile app next week?"),
  turn(4, "rep", "Yes, I can call you on Monday at ten in the morning. Does that work?"),
  turn(5, "customer", "Yes, please call me on Monday at ten in the morning."),
];
const absent = "No next action could be verified.";
const revise = (source: Evidence[], index: number, text: string) =>
  source.map((t, i) => (i === index ? { ...t, text } : t));
const cedarNumeric = [
  ...cedar.slice(0, 5),
  turn(5, "customer", "Actually, Tuesday is full, let’s do Thursday at 2 Eastern instead."),
  turn(6, "rep", "Thursday at 2 Eastern, I’ll show you the export then."),
  turn(7, "customer", "That works for me, thanks."),
];
const mapleNumeric = [
  ...maple.slice(0, 4),
  turn(4, "rep", "Yes, I can call you on Monday at 10 in the morning. Does that work?"),
  turn(5, "customer", "Yes. Please call me on Monday at 10 in the morning."),
];
async function generate(source: Evidence[], overrides: Record<string, unknown> = {}) {
  const ask = vi.fn(
    async (o: PALCallOptions): Promise<PALResult> => ({
      model: o.model ?? pilotModel,
      content: "",
      provider: "openai",
      tokensIn: 0,
      tokensOut: 0,
      actualCostUsd: 0,
      credits: 0,
      latencyMs: 0,
      toolResult: {
        proof: [0, 1],
        need: "The buyer handles schedule changes.",
        coaching: "Explore the impact of missed updates.",
        action: "",
        actionIds: [],
        detail: "",
        detailIds: [],
        scenario: "We need to track changes.",
        question: "How do you share updates today?",
        when: "If they mention manual updates",
        follow: "How often do you miss a change?",
        verified: [],
        ...overrides,
      },
    }),
  );
  const result = await jointCoach(
    source,
    "Scheduling",
    { anchors: [0, 1], final: source.slice(-4).map((t) => t.turn_id), candidates: "" },
    ask,
  );
  expect(ask).toHaveBeenCalledOnce();
  return result;
}
function read(terra: unknown, source: Evidence[]) {
  const result = currentPacket([{ complete: true, terra }], source, jointCoachRevision);
  return result?.practice?.finding ?? result?.finding;
}
it.each([
  {
    source: cedar,
    text: "The rep agreed to show the export on Thursday at two Eastern.",
    ids: [5, 6, 7],
  },
  {
    source: maple,
    text: "The rep agreed to call the buyer on Monday at ten in the morning.",
    ids: [4, 5],
  },
  {
    source: cedarNumeric,
    text: "The rep agreed to show the export on Thursday at 2 Eastern.",
    ids: [5, 6, 7],
  },
  {
    source: mapleNumeric,
    text: "The rep agreed to call the buyer on Monday at 10 in the morning.",
    ids: [4, 5],
  },
])(
  "recovers $text on new, stored and previously withheld packets",
  async ({ source, text, ids }) => {
    const r = await generate(source);
    const expected = {
      next: text,
      actionEvidence: ids,
      evidence: [0, 1, ...ids],
      proofEvidence: [0, 1],
    };
    expect(r.card.next).toBe(text);
    expect(r.finding).toMatchObject(expected);
    expect(r.practice).toBeTruthy();
    expect(read(r, source)).toMatchObject(expected);
    const finding = { ...r.finding, next: absent, actionEvidence: [], evidence: [0, 1] };
    for (const practice of [null, { ...r.practice, finding }]) {
      const old = { ...r, practice, finding };
      const copy = structuredClone(old);
      expect(read(old, source)).toMatchObject(expected);
      expect(old).toEqual(copy);
    }
    const cancelled = [...source, turn(source.length, "customer", "Please cancel that.")];
    expect(read(r, cancelled)?.next).toBe(absent);
  },
);
it.each([
  ["question", revise(cedar, 7, "That works for me?")],
  [
    "contradiction",
    revise(cedar, 5, "Thursday is full. Let's do Thursday at two Eastern instead."),
  ],
  ["withdrawal", revise(cedar, 7, "That works for me. Actually, cancel that.")],
  ["unconfirmed", cedar.slice(0, 7)],
  ["possible demo", revise(cedar, 6, "Thursday at two Eastern. I might show you the export then.")],
  ["wrong time zone", revise(cedar, 6, "Thursday at two Pacific. I'll show you the export then.")],
  ["different day", revise(maple, 5, "Yes, please call me on Tuesday at ten in the morning.")],
  ["different hour", revise(maple, 5, "Yes, please call me on Monday at two in the morning.")],
  ["missing qualifier", revise(maple, 5, "Yes, please call me on Monday at ten.")],
  [
    "condition",
    revise(maple, 5, "Yes, please call me on Monday at ten in the morning if legal agrees."),
  ],
  ["opt-out", revise(maple, 1, "Please do not call me.")],
  ["restricted channel", revise(maple, 1, "Email only.")],
  ["unanswered", maple.slice(0, 5)],
  ["wrong speaker", [...maple.slice(0, 5), turn(5, "rep", maple[5].text)]],
  ["later change", [...maple, turn(6, "customer", "Make that Friday.")]],
  ["unknown speaker", [...maple, turn(6, "unknown", "Thanks.")]],
] as const)("withholds %s", async (_, source) => {
  expect(acceptedAppointment([...source])).toBeUndefined();
  const result = await generate([...source]);
  expect(result.card.next).toBe(absent);
  expect(read(result, [...source])?.next).toBe(absent);
});
it("requires all supporting turns to be visible and indexed", () => {
  expect(acceptedAppointment(cedar, new Set([5, 6]))).toBeUndefined();
  expect(
    acceptedAppointment([...maple.slice(0, 5), turn(7, "customer", maple[5].text)]),
  ).toBeUndefined();
});
it("avoids adding a guessed meridiem, superseded time or unrelated promises", async () => {
  const result = await generate(cedar, {
    action: "The rep agreed to show the export on Tuesday at ten.",
    actionIds: [4, 5],
  });
  expect(result.card.next).toBe("The rep agreed to show the export on Thursday at two Eastern.");
});
const buyerCall = [
  ...maple.slice(0, 3),
  turn(3, "customer", "Can you call me Friday at three?"),
  turn(4, "rep", "Sure, I’ll call you Friday at 3."),
];
it.each([
  {
    source: [
      ...cedar.slice(0, 5),
      turn(5, "customer", "Could we do Thursday at 2 Eastern instead?"),
      turn(6, "rep", "Thursday at 2 Eastern works. I'll show you the export then."),
      turn(7, "customer", "Perfect, thank you."),
    ],
    next: "The rep agreed to show the export on Thursday at 2 Eastern.",
  },
  { source: buyerCall, next: "The rep agreed to call the buyer on Friday at three." },
  {
    source: [...revise(buyerCall, 4, "Friday at three works."), turn(5, "customer", "Thanks.")],
    next: "The rep agreed to call the buyer on Friday at three.",
  },
  {
    source: revise(cedar, 5, "Actually, make that Thursday at two Eastern."),
    next: "The rep agreed to show the export on Thursday at two Eastern.",
  },
])("retains buyer-led rescheduling for $next", async ({ source, next }) => {
  const r = await generate(source);
  expect(r.card.next).toBe(next);
  expect(read(r, source)?.next).toBe(next);
});
it.each([
  "Friday at three works?",
  "I'll call you Friday at four.",
  "Friday at three works if I get approval.",
  "Yes, I can email you Friday at three.",
  "Sounds good.",
])("does not turn %s into a confirmed callback", (reply) => {
  expect(acceptedAppointment(revise(buyerCall, 4, reply))).toBeUndefined();
});
it("does not reintroduce the discarded time from detail or an older packet", async () => {
  const stale = "The rep agreed to show the export on Tuesday at ten.";
  const r = await generate(cedar, { detail: stale, detailIds: [4, 5] });
  const expected = "The rep agreed to show the export on Thursday at two Eastern.";
  expect(r.card.next).toBe(expected);
  const finding = { ...r.finding, next: expected + " " + stale };
  expect(read({ ...r, finding, practice: { ...r.practice, finding } }, cedar)?.next).toBe(expected);
});
it("does not convert the buyer's unconfirmed request into agreement via detail", async () => {
  const r = await generate(buyerCall.slice(0, 4), {
    detail: "The rep agreed to call the buyer on Friday at three.",
    detailIds: [3],
  });
  expect(r.card.next).toBe(absent);
});
