import { expect, it, vi } from "vitest";
import {
  currentPacket,
  localWriterTest,
} from "../../../supabase/functions/_shared/coaching/terra-route";
import { tailorPractice } from "../../../supabase/functions/_shared/coaching/coaching-plan";
import {
  jointCoach,
  jointCoachRevision,
  respectsDeferral,
} from "../../../supabase/functions/_shared/coaching/joint-coach";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { Practice } from "../../../supabase/functions/_shared/coaching/next-call-practice";

const org = "00000000-0000-0000-0000-000000000011";
it("never enables the writer for hosted storage, arbitrary URLs or another tenant", () => {
  const config: Record<string, string> = { SUPABASE_URL: "http://127.0.0.1:54321" };
  vi.stubGlobal("Deno", { env: { get: (k: string) => config[k] } });
  try {
    expect(localWriterTest(org)).toBe(false);
    config.BYLDA_PRACTICE_WRITER_TEST_ORG = org;
    expect(localWriterTest(org)).toBe(true);
    expect(localWriterTest(org.slice(0, -1) + "2")).toBe(false);
    for (const host of [
      "https://project.supabase.co",
      "https://localhost.example.org",
      "https://localhost@remote.invalid",
      "https://127.0.0.1/remote",
      "",
    ]) {
      config.SUPABASE_URL = host;
      expect(localWriterTest(org)).toBe(false);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
function exercise(scenario: string, question: string, follow: string): Practice {
  return {
    turn: 0,
    source: "buyer",
    scenario,
    question,
    when: "If they confirm the constraint",
    follow,
    topic: "Review",
    check: "Check the remaining step.",
    model: "base",
    finding: {
      need: "A specific answer",
      coaching: "Follow their request.",
      next: "Leave the agreed route intact.",
      evidence: [0, 1],
      actionEvidence: [0, 1],
    },
  };
}
it.each([
  [
    "The payroll fee increases for late processing.",
    "Could I check options for Thursday processing before Friday payday?",
    "What is the latest acceptable cutoff?",
    "budget",
  ],
  [
    "You can call here and talk to our accountant.",
    "Should I ask for the accountant when I call here?",
    "What should I mention if they are away?",
    "relay",
  ],
])(
  "keeps the original rehearsal and source reference without a second writer for %s",
  async (buyer, question, follow, id) => {
    const source = sourceTurns(null, "Buyer: " + buyer + "\nRep: Could I check one thing?");
    const practice = exercise(buyer, question, follow);
    const kept = await tailorPractice(
      source,
      practice,
      null,
      "",
      { focus: { skill: "listening", missed: 3, opportunities: 5 }, outcome: null },
      null,
    );
    expect(kept.method?.id).toBe(id);
    expect(kept.method?.tailored).toBe(false);
    expect(kept.method?.library?.sourceIds.length).toBeGreaterThan(0);
    const packet = currentPacket(
      [
        {
          complete: true,
          terra: { revision: jointCoachRevision, practice: kept, finding: practice.finding },
        },
      ],
      source,
      jointCoachRevision,
    );
    expect(packet?.practice).toMatchObject(practice);
    expect(packet?.canGenerate).toBe(false);
  },
);
const deferred = "We are not considering a change at this point.";
const script = exercise(
  "We are staying put.",
  "What savings would make switching worthwhile?",
  "How would you compare providers?",
);
const stored = [
  {
    complete: true,
    terra: { revision: jointCoachRevision, practice: script, finding: script.finding },
  },
];
const turns = (reply: string) =>
  sourceTurns(null, "Buyer: " + deferred + "\nRep: Would a check-in help?\nBuyer: " + reply);
it("rejects an active evaluation on fresh and cached practice after an occasional check-in", async () => {
  const source = turns("Checking in every once in a while is fine.");
  const packet = currentPacket(stored, source, jointCoachRevision);
  expect(packet).toMatchObject({ state: "withheld", canGenerate: false, finding: script.finding });
  expect(packet?.practice).toBeUndefined();
  const result = await jointCoach(
    source,
    "Payroll",
    { anchors: [0, 1], final: [1, 2], candidates: "" },
    async () =>
      ({
        model: "base",
        toolResult: {
          ...script,
          need: "The buyer is deferring a change.",
          coaching: "Respect the pause.",
          action: "The buyer welcomed occasional check-ins.",
          detail: "",
          proof: [0, 1],
          actionIds: [1, 2],
          detailIds: [],
          verified: [],
        },
      }) as never,
  );
  expect(result.practice).toBeNull();
  expect(result.finding.need).toBeTruthy();
  expect(result.finding.next).toContain("occasional");
});
it("honors an explicit later quote request and leaves safe timing alone", () => {
  for (const next of [
    "Please send me a quote.",
    "Can you give us a new quote?",
    "Let's compare prices.",
  ]) {
    expect(currentPacket(stored, turns(next), jointCoachRevision)?.state).toBe("available");
  }
  for (const next of [
    "Maybe send me a quote later.",
    "An occasional follow-up is fine.",
    "Please do not send me a quote.",
  ]) {
    expect(currentPacket(stored, turns(next), jointCoachRevision)?.state).toBe("withheld");
    expect(
      respectsDeferral(turns(next), "When would a check-in work?", "What time would suit you?"),
    ).toBe(true);
  }
});
it("keeps the finding and suppresses an old script after an explicit contact refusal", () => {
  const packet = currentPacket(
    stored,
    turns("Add us to your do-not-call list."),
    jointCoachRevision,
  );
  expect(packet?.state).toBe("withheld");
  expect(packet?.finding).toEqual(script.finding);
});
it("requires geographic evidence throughout both fresh and stored follow-ups", async () => {
  const source = turns("Please send us a quote.");
  const q = {
    ...script,
    scenario: "We are reviewing costs.",
    question: "Which locations are in scope?",
    when: "If they mention countries",
    follow: "Which location comes first?",
  };
  const fresh = await jointCoach(
    source,
    "Payroll",
    { anchors: [0, 1], final: [1, 2], candidates: "" },
    async () =>
      ({
        model: "base",
        toolResult: {
          ...q,
          need: "They want a quote.",
          coaching: "Answer first.",
          action: "",
          detail: "",
          proof: [0, 1],
          actionIds: [],
          detailIds: [],
          verified: [],
        },
      }) as never,
  );
  expect(fresh.practice).toBeNull();
  const packet = currentPacket(
    [{ complete: true, terra: { revision: jointCoachRevision, practice: q, finding: q.finding } }],
    source,
    jointCoachRevision,
  );
  expect(packet?.state).toBe("withheld");
  expect(packet?.finding).toEqual(q.finding);
});

it("removes unsupported saved commitments everywhere and keeps the verified callback", () => {
  const source = sourceTurns(
    null,
    "Buyer: Our legal team needs the current agreement. Thursday works for a call.\nRep: I will check which agreement applies. I will call on Thursday.",
  );
  const practice = exercise(
    "We need the current agreement.",
    "What does legal need to review first?",
    "What detail would help them decide?",
  );
  const claim = "The manager will send the contract today.";
  const finding = {
    ...practice.finding!,
    need: "The buyer needs the agreement.",
    coaching: "Clarify the version. " + claim,
    next: "Both agreed to a Thursday callback. " + claim,
  };
  practice.finding = { ...finding, need: claim };
  practice.alternate = {
    when: "If they need to see the terms",
    follow: "Since the manager will send the contract today, what happens next?",
  };
  const packet = currentPacket(
    [{ complete: true, terra: { revision: jointCoachRevision, practice, finding } }],
    source,
    jointCoachRevision,
  );
  expect(packet?.state).toBe("available");
  expect(packet?.canGenerate).toBe(false);
  expect(packet?.practice?.finding).toMatchObject({
    need: "The buyer needs the agreement.",
    coaching: "Clarify the version.",
    next: "Both agreed to a Thursday callback.",
  });
  expect(packet?.practice?.alternate).toBeUndefined();
  expect(practice.finding.need).toBe(claim);
});
