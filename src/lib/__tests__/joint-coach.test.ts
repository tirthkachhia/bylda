import { it, expect, vi } from "vitest";
import {
  coachWindow,
  decisionIndex,
  respectsDeferral,
  checkedClause,
  jointCoach,
  jointCoachRevision,
  safePriority,
  groundedRehearsal,
} from "../../../supabase/functions/_shared/coaching/joint-coach";
import { includeCandidates } from "../../../supabase/functions/_shared/coaching/progressive-analysis";
import {
  jointEnabled,
  currentPacket,
} from "../../../supabase/functions/_shared/coaching/terra-route";
import { evidenceReviewTool } from "../../../supabase/functions/_shared/coaching/evidence-review";
import { pilotModel } from "../../../supabase/functions/_shared/pal/coaching-responses";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
function turn(turn_id: number, speaker: Evidence["speaker"], text: string): Evidence {
  return { turn_id, speaker, text, start_s: null, end_s: null };
}
const call = [
  turn(0, "customer", "We need to compare payroll costs."),
  turn(1, "rep", "I cover accounts in multiple countries. Can I call Friday at 10:30?"),
  turn(2, "customer", "Yes, Friday at 10:30 works."),
  turn(3, "rep", "I can send an estimate after the call."),
];
const brief = { final: [1, 2], anchors: [0, 1], candidates: "N+1/2" };
const response = {
  proof: [0, 1],
  need: "The buyer wants to compare costs.",
  coaching: "Clarify which charges to include.",
  action: "Both agreed to a Friday callback at 10:30.",
  actionIds: [1, 2],
  detail: "The rep promised a $99 discount.",
  detailIds: [3],
  scenario: "I'm comparing payroll costs.",
  question: "Which fees matter most to your comparison?",
  when: "If they say onboarding charges",
  follow: "How many new hires are you budgeting for?",
  verified: [],
};
function mock(d: Record<string, unknown> = {}) {
  return vi.fn(
    async (o: PALCallOptions): Promise<PALResult> => ({
      model: o.model ?? pilotModel,
      content: "",
      provider: "openai",
      tokensIn: 0,
      tokensOut: 0,
      actualCostUsd: 0.002,
      credits: 1,
      latencyMs: 12,
      toolResult: { ...response, ...d },
    }),
  );
}
it("keeps a verified callback when the separate price lacks support, with the same practice packet", async () => {
  const ask = mock();
  const r = await jointCoach(call, "Payroll", brief, ask);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(r.card.next).toBe(response.action);
  expect(r.finding.actionEvidence).toEqual([1, 2]);
  expect(r.observations).toEqual([]);
  expect(r.ontology.outcome).toBe("unknown");
  const cached = currentPacket([{ complete: true, terra: r }], call, jointCoachRevision);
  expect(cached?.practice?.finding?.next).toEqual(r.card.next);
  expect(cached?.canGenerate).toBe(false);
  expect(currentPacket([{ complete: true, terra: r }], call)).toBeNull();
});
it.each(["Tuesday at 10:30", "Friday at 10:31", "A payment cleared", "Approved for $200"])(
  "withholds unsupported details %s",
  (v) => {
    expect(checkedClause(v, [1, 2], call)).toBe("");
  },
);
it("requires two speakers for a confirmed meeting", () => {
  expect(checkedClause("The buyer agreed to a Friday call.", [1], call)).toBe("");
});
it("keeps source-proven dates when the term is in a separate citation", async () => {
  const r = await jointCoach(
    call,
    "Payroll",
    brief,
    mock({
      action: "The rep offered to send an estimate after the Friday call.",
      actionIds: [3],
      detail: "",
      detailIds: [1],
    }),
  );
  expect(r.finding.next).toContain("Friday");
  expect(r.finding.actionEvidence).toEqual([3, 1]);
});
it("does not turn seller geography into buyer operations", async () => {
  const r = await jointCoach(
    call,
    "Payroll",
    brief,
    mock({ scenario: "We have payroll in several countries." }),
  );
  expect(r.practice).toBeNull();
  expect(r.card.question).toBe("");
  expect(r.card.next).toContain("Friday");
});
it("distinguishes reported speech from an opt-out", () => {
  expect(
    groundedRehearsal([turn(0, "customer", "The next person might just hang up.")], "We can talk."),
  ).toBe(true);
  for (const v of ["Please hang up.", "Hang up.", "Do not contact me.", "Leave me alone."])
    expect(groundedRehearsal([turn(0, "customer", v)], "We can talk.")).toBe(false);
});
it("drops protected standalone clauses without sharing numbers", () => {
  expect(
    safePriority(
      "The buyer is comparing premiums; she cannot access her account number until later.",
    ),
  ).toBe("The buyer is comparing premiums.");
  expect(safePriority("Account number 12345678")).toBe("");
  expect(safePriority("The buyer wants a quote; only if approved.")).toBe("");
});
it("uses only cited, available turns with no private or nonexistent references", async () => {
  const src = [...call, turn(4, "rep", "password 1234")];
  const ask = mock({ proof: [0, 1, 4, 990] });
  const r = await jointCoach(src, "Payroll", brief, ask);
  expect(ask.mock.calls[0][0].userPrompt).not.toContain("1234");
  expect(r.finding.evidence).toEqual([0, 1, 2]);
  expect(r.partial).toBe(true);
});
it("limits a long coach input while retaining later corrections and exact indices", () => {
  const src = Array.from({ length: 450 }, (_, i) =>
    turn(i, "rep", "The team is still discussing how to proceed with the next step."),
  );
  src[417] = turn(417, "customer", "Instead, the effective date is tomorrow.");
  const win = coachWindow(src, { final: [416], anchors: [120] });
  expect(win.partial).toBe(true);
  expect(win.text.length).toBeLessThanOrEqual(16600);
  expect(win.text).toContain("417B Instead");
  expect(win.visible.has(120)).toBe(true);
});
it("keeps native review intact when adding proposals", () => {
  const p = includeCandidates({
    systemPrompt: "Review every claim.",
    tool: evidenceReviewTool,
    userPrompt: "{}",
  });
  expect(p.tool?.parameters.required).toContain("candidates");
  expect(evidenceReviewTool.parameters.required).not.toContain("candidates");
  expect(p.userPrompt).toBe("{}");
});
it("requires all three server gates and keeps other tenants out", () => {
  const org = "00000000-0000-0000-0000-000000000001";
  const enabled = new Set(["BYLDA_TERRA_FIRST_ORG", "BYLDA_TERRA_EVIDENCE_ORG"]);
  vi.stubGlobal("Deno", { env: { get: (k: string) => (enabled.has(k) ? org : undefined) } });
  try {
    expect(jointEnabled(org)).toBe(false);
    enabled.add("BYLDA_JOINT_COACH_ORG");
    expect(jointEnabled(org)).toBe(true);
    expect(jointEnabled(org.replace(/1$/, "2"))).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("recovers a specific delivery problem without another analysis request", async () => {
  const exchange = [
    turn(0, "customer", "I didn't receive the email."),
    turn(1, "rep", "We can call instead."),
  ];
  const ask = mock({ scenario: "", question: "", when: "", follow: "", proof: [0, 1] });
  ask.mockImplementationOnce(ask.getMockImplementation()!).mockImplementationOnce(
    mock({
      scenario: "The email hasn't arrived.",
      question: "Would a call work instead?",
      when: "If they prefer a call this afternoon",
      follow: "What time works this afternoon?",
    }),
  );
  const result = await jointCoach(exchange, "Software", { final: [1], anchors: [0] }, ask);
  expect(ask.mock.calls.map(([o]) => o.tool?.name)).toEqual(["coach_exchange", "rehearse"]);
  expect(result.practice?.question).toBe("Would a call work instead?");
  expect(result.practice?.finding).toBe(result.finding);
});
it("keeps protected boundaries and simple message-taking out of repairs", async () => {
  for (const text of ["I can take a message.", "I did not receive it. Do not call me again."]) {
    const ask = mock({ scenario: "", question: "", when: "", follow: "" });
    const result = await jointCoach(
      [turn(0, "customer", text), ...call.slice(1)],
      "Payroll",
      brief,
      ask,
    );
    expect(ask).toHaveBeenCalledTimes(1);
    expect(result.practice).toBeNull();
  }
});
it("recovers a question behind a redundant preface without another model call", async () => {
  const ask = mock({ question: "Would it help to compare fees? Which fees should we include?" });
  const result = await jointCoach(call, "Payroll", brief, ask);
  expect(result.practice?.question).toBe("Which fees should we include?");
  expect(ask).toHaveBeenCalledTimes(1);
});
it("never treats two substantive questions as one", async () => {
  const r = await jointCoach(
    call,
    "Payroll",
    brief,
    mock({ question: "How many people? Who handles this?" }),
  );
  expect(r.practice).toBeNull();
});
it("can still read the card when an optional repair fails", async () => {
  const ask = mock({ scenario: "", question: "", when: "", follow: "" });
  ask
    .mockImplementationOnce(ask.getMockImplementation()!)
    .mockRejectedValueOnce(Error("Unavailable"));
  const result = await jointCoach(
    [turn(0, "customer", "I did not receive it."), ...call.slice(1)],
    "Payroll",
    brief,
    ask,
  );
  expect(ask).toHaveBeenCalledTimes(2);
  expect(result.practice).toBeNull();
  expect(result.finding.next).toBe(response.action);
});
it("separates future check-ins from permission to reopen a decision", () => {
  const turns = [
    turn(0, "customer", "We might consider it, but not right now."),
    turn(1, "customer", "A periodic check-in is fine."),
  ];
  expect(respectsDeferral(turns, "Should we compare quotes?", "")).toBe(false);
  expect(respectsDeferral(turns, "When would a check-in be useful?", "")).toBe(true);
  expect(
    respectsDeferral(
      [...turns, turn(2, "customer", "Let's compare quotes.")],
      "Should we compare quotes?",
      "",
    ),
  ).toBe(true);
  expect(
    respectsDeferral(
      [turn(0, "customer", "No, not right now.")],
      "Which prices would you compare?",
      "",
    ),
  ).toBe(true);
});

it("can add one attributed coaching move to the existing request on a specific buyer cue", async () => {
  const buyer = turn(0, "customer", "Our legal team needs to review the contract.");
  const seller = turn(1, "rep", "I can check the process.");
  const ask = mock();
  const localBrief = { final: [1], anchors: [0] };
  await jointCoach([buyer, seller], "Payroll", localBrief, ask, true);
  expect(ask).toHaveBeenCalledTimes(1);
  const [input] = (ask.mock.calls[0][0].userPrompt ?? "").split("\n");
  expect(JSON.parse(input).practiceGuide).toEqual({
    turn: 0,
    move: expect.stringContaining("Keep document review separate from approval or signature."),
  });
  expect(ask.mock.calls[0][0].systemPrompt).toContain("It is never evidence");
});

it.each([
  [
    "The manager will send the contract today.",
    "Since the manager will send the contract today, what should it cover?",
  ],
  [
    "The buyer needs the contract the manager will send today.",
    "What would you review first in the contract that the manager will send today?",
  ],
])(
  "checks commitment premises in primary findings and rehearsal questions",
  async (claim, question) => {
    const ask = mock({
      need: "The buyer wants to compare costs. " + claim,
      coaching: "Clarify which charges to include. " + claim,
      question,
    });
    const result = await jointCoach(call, "Payroll", brief, ask);
    expect(result.finding.need).toBe("The buyer wants to compare costs.");
    expect(result.finding.coaching).toBe("Clarify which charges to include.");
    expect(result.practice).toBeNull();
    expect(result.finding.next).toBe(response.action);
  },
);

it("keeps an accepted callback and rejects a workaround after a buyer says to wait", async () => {
  const source = [
    turn(0, "customer", "We need a read-only pilot."),
    turn(1, "rep", "I can call Friday. Should we use a different machine list?"),
    turn(2, "customer", "Friday works for the call. No, wait for the cleared sample."),
  ];
  const ask = mock({
    coaching: "Confirm the pilot scope. Ask what cleared information can be used while waiting.",
    action: "Both agreed to a Friday callback.",
    detail: "",
    question: "What cleared information can we use while the sample is pending?",
  });
  const result = await jointCoach(source, "Pilot", brief, ask);
  expect(result.finding.coaching).toBe("Confirm the pilot scope.");
  expect(result.finding.next).toBe("Both agreed to a Friday callback.");
  expect(result.practice).toBeNull();
  expect(respectsDeferral(source, "Who lets us know when it is cleared?", "")).toBe(true);
  expect(
    respectsDeferral(
      [...source, turn(3, "customer", "Actually, you can use the approved spreadsheet.")],
      "What can we use while the sample is pending?",
      "",
    ),
  ).toBe(true);
});

it.each([
  ["old cue without a native anchor", [1], []],
  ["later do-not-call", [0], [turn(2, "customer", "Please add us to your do-not-call list.")]],
  ["masked ending", [0], [turn(2, "unknown", "[omitted]")]],
])("keeps the baseline prompt for %s", async (_, anchors, ending) => {
  const source = [
    turn(0, "customer", "Our legal team needs to review the contract."),
    turn(1, "rep", "I can check the process."),
    ...ending,
  ];
  const baseline = mock();
  const candidate = mock();
  const localBrief = { final: [source.length - 1], anchors };
  await jointCoach(source, "Payroll", localBrief, baseline);
  await jointCoach(source, "Payroll", localBrief, candidate, true);
  expect(candidate.mock.calls).toEqual(baseline.mock.calls);
});

it("matches a spoken calendar day without borrowing a date from another month", () => {
  const source = [
    turn(0, "rep", "I can send the setup checklist by Tuesday, May twelfth."),
    turn(1, "customer", "Yes, please send that Tuesday."),
  ];
  expect(
    checkedClause("The rep offered to send the checklist by Tuesday, May 12.", [0, 1], source),
  ).toContain("May 12");
  expect(
    checkedClause("The rep offered to send the checklist by Tuesday, April 12.", [0, 1], source),
  ).toBe("");
});

it.each([
  [
    "Okay. I can send the setup checklist by Tuesday, May twelfth.",
    "Yes, please send that Tuesday. I might get a sample by Thursday, but only if it is cleared.",
    "The rep agreed to send the setup checklist by Tuesday, May 12.",
  ],
  [
    "I can get back to you by Wednesday with what billing confirms in writing.",
    "Wednesday is fine. I'll review it with finance when it comes in.",
    "The rep agreed to follow up with what billing confirms in writing by Wednesday.",
  ],
])(
  "recovers an independently accepted material handoff with no second inference",
  async (offer, reply, expected) => {
    const source = [
      turn(0, "customer", "We need more information before we can decide."),
      turn(1, "rep", offer),
      turn(2, "customer", reply),
    ];
    const ask = mock({
      action: "The buyer signed the contract.",
      detail: "A payment cleared.",
      scenario: "",
      question: "",
      when: "",
      follow: "",
    });
    const result = await jointCoach(source, "Software", { ...brief, final: [1, 2] }, ask);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(result.finding).toMatchObject({ next: expected, actionEvidence: [1, 2] });
    const read = currentPacket([{ complete: true, terra: result }], source, jointCoachRevision);
    expect(read?.finding?.next).toBe(expected);
  },
);

it.each([
  ["Yes.", undefined],
  ["Tuesday works?", undefined],
  ["Please send that Wednesday.", undefined],
  ["Yes, please send that Tuesday. Only if legal clears it.", undefined],
  ["Yes, please send that Tuesday. But we need legal to approve first.", undefined],
  ["Yes, please send that Tuesday.", turn(3, "rep", "Actually, make that Wednesday.")],
  ["Tuesday works.", turn(3, "rep", "Make that Tuesday, May nineteenth.")],
  ["Tuesday works.", turn(3, "rep", "I can't send it on Tuesday.")],
  ["Tuesday works.", turn(3, "rep", "My manager will send it, not me.")],
  ["Tuesday works. Our team will send it, not you.", undefined],
  ["Tuesday works. We need legal approval before you send it.", undefined],
  ["Tuesday works. Use the portal only, no email.", undefined],
  ["Yes, please send that Tuesday.", turn(3, "customer", "Please send it on Thursday.")],
  ["Yes, please send that Tuesday.", turn(3, "unknown", "[omitted]")],
])("does not recover an ambiguous or superseded commitment from %s", async (reply, tail) => {
  const source = [
    turn(0, "customer", "We need more information before we can decide."),
    turn(1, "rep", "I can send the setup checklist by Tuesday, May twelfth."),
    turn(2, "customer", reply),
    ...(tail ? [tail] : []),
  ];
  const ask = mock({ action: "", detail: "" });
  const result = await jointCoach(source, "Software", { ...brief, final: [1, 2] }, ask);
  expect(result.finding).toMatchObject({
    next: "No next action could be verified.",
    actionEvidence: [],
  });
});

it.each([
  "The rep agreed to email the setup checklist by Tuesday, May 12.",
  "The buyer agreed to send the setup checklist by Tuesday, May 12.",
  "The rep agreed to send the setup checklist by Tuesday, May 12 if legal approves.",
])(
  "checks the source-backed actor, channel and condition of an accepted handoff",
  async (claim) => {
    const source = [
      turn(0, "customer", "We need more information before we can decide."),
      turn(1, "rep", "I can send the setup checklist by Tuesday, May twelfth."),
      turn(2, "customer", "Tuesday works."),
    ];
    const expected = "The rep agreed to send the setup checklist by Tuesday, May 12.";
    expect(checkedClause(expected, [1, 2], source)).toBe(expected);
    expect(checkedClause(claim, [1, 2], source)).toBe("");
    const run = await jointCoach(
      source,
      "Software",
      { ...brief, final: [1, 2] },
      mock({ action: claim, actionIds: [1, 2], detail: "" }),
    );
    expect(run.finding.next).toBe(expected);
    const canceled = [...source, turn(3, "customer", "Do not send that checklist.")];
    const read = currentPacket([{ complete: true, terra: run }], canceled, jointCoachRevision);
    expect((read?.practice?.finding ?? read?.finding)?.next).toBe(
      "No next action could be verified.",
    );
  },
);

it("lets a later correction supersede a direct document promise", () => {
  const source = [
    turn(0, "rep", "I will send the setup checklist by Tuesday, May twelfth."),
    turn(1, "customer", "Tuesday works."),
  ];
  const claim = "The rep agreed to send the setup checklist by Tuesday, May 12.";
  expect(checkedClause(claim, [0, 1], source)).toBe(claim);
  expect(
    checkedClause(claim, [0, 1], [...source, turn(2, "rep", "Make that Tuesday, May nineteenth.")]),
  ).toBe("");
});

it("does not recover a billing follow-up when the buyer asks to wait for approval", async () => {
  const source = [
    turn(0, "customer", "We need the written refund terms."),
    turn(1, "rep", "I can get back to you by Wednesday with what billing confirms in writing."),
    turn(2, "customer", "Wednesday is fine. Wait for my approval before following up."),
  ];
  const result = await jointCoach(
    source,
    "Software",
    { ...brief, final: [1, 2] },
    mock({ action: "", detail: "" }),
  );
  expect(result.finding.next).toBe("No next action could be verified.");
});

it("passes visible shared decision references to the writer in a single request", async () => {
  const ask = mock();
  await jointCoach(call, "Payroll", brief, ask);
  expect(ask).toHaveBeenCalledTimes(1);
  const header = JSON.parse((ask.mock.calls[0][0].userPrompt ?? "").split("\n")[0]);
  expect(header.reviewTurns).toEqual({ buyer: [0], seller: [1], checkEnding: [1, 2] });
});

it("never reintroduces hidden, missing or ambiguous turns through decision references", () => {
  const source = [...call, turn(4, "unknown", "Sounds good.")];
  const mixed = [3, 1, 2, 2, -1, 4, 77, 0];
  expect(
    decisionIndex(source, { ...brief, anchors: mixed, final: mixed }, new Set([0, 2, 3, 4, 77])),
  ).toEqual({ buyer: [0, 2], seller: [3], checkEnding: [0, 2, 3] });
});

import { scopeAssent } from "../../../supabase/functions/_shared/coaching/assent-scope";

it("keeps an offer separate from an inaudible reply and sign-off", () => {
  const lines = [
    turn(0, "rep", "Could we schedule a visit?"),
    turn(1, "customer", "[omitted]"),
    turn(2, "customer", "Okay, thank you."),
  ];
  const claim = "The seller offered a visit, and the customer agreed.";
  expect(scopeAssent(claim, [0, 2], lines)).toBe(
    "The seller offered a visit, but acceptance is unclear.",
  );
  expect(
    scopeAssent(
      claim,
      [0, 2],
      [...lines.slice(0, 2), turn(2, "customer", "Yes, please book that.")],
    ),
  ).toBe(claim);
});

it("separates ability to relay information from a firm commitment", () => {
  const lines = [
    turn(0, "rep", "I'll email the proposal."),
    turn(1, "customer", "I can forward it to my boss."),
    turn(2, "customer", "I'll forward it today."),
  ];
  const claim = "The customer agreed to forward it to their boss.";
  expect(scopeAssent(claim, [0, 1], lines)).toContain("possible forwarding");
  expect(scopeAssent(claim, [0, 1, 2], lines)).toBe(claim);
});

it("only attributes acceptance to the buyer present for the booking", () => {
  const claim = "The buyer and the advisor agreed to meet Friday.";
  const result = scopeAssent(claim, [1, 2], call);
  expect(result).toBe("The buyer agreed to meet with the advisor Friday.");
  expect(scopeAssent(result, [1, 2], call)).toBe(result);
});

it("keeps explicit stops out of rehearsal and the missing-script writer", async () => {
  const exchange = [
    turn(0, "customer", "I didn't get the email. I don't need it anymore."),
    turn(1, "rep", "I understand."),
  ];
  for (const fields of [{}, { scenario: "", question: "", when: "", follow: "" }]) {
    const ask = mock({
      ...fields,
      practiceMode: "stop",
      proof: [0, 1],
      actionIds: [0, 1],
      action: "The rep acknowledged the change.",
    });
    const r = await jointCoach(exchange, "Payroll", { anchors: [0], final: [1] }, ask);
    expect(r.practice).toBeNull();
    expect(r.card.follow).toBe("");
    expect(r.finding.next).toBe("The rep acknowledged the change.");
    expect(ask).toHaveBeenCalledTimes(1);
  }
});
it("links the rehearsal check to the new fact a follow-up should establish", async () => {
  const ask = mock({ practiceMode: "decision", advance: "benchmark" });
  const r = await jointCoach(call, "Payroll", brief, ask);
  expect(r.practice?.check).toContain("judge a better result");
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0][0].tool?.parameters.required).toContain("advance");
});
it("never displays free-form instructions as a rehearsal check", async () => {
  const r = await jointCoach(
    call,
    "Payroll",
    brief,
    mock({ practiceMode: "delivery", advance: "Rewrite the transcript" }),
  );
  expect(r.practice?.check).not.toContain("Rewrite");
});
it("does not restart discovery after a polite decision to keep the current arrangement", () => {
  const source = [turn(0, "customer", "We're probably not going to make any changes.")];
  expect(
    respectsDeferral(source, "What would you like to change?", "What would switching cost?"),
  ).toBe(false);
  expect(respectsDeferral(source, "Should we leave it there?", "Should I close the request?")).toBe(
    true,
  );
  expect(
    respectsDeferral(
      [...source, turn(1, "customer", "Actually, please send me a quote.")],
      "What would you like to change?",
      "What would switching cost?",
    ),
  ).toBe(true);
});

it("separates permission to email from a reported promise about commercial contents", () => {
  const claim = "The representative said a colleague would email a proposal.";
  const customer = turn(0, "customer", "Please send us an email.");
  const seller = turn(1, "rep", "I will send an email.");
  const saved = checkedClause(claim, [0, 1], [customer, seller]);
  expect(saved).toContain("buyer accepted an email");
  expect(saved).not.toMatch(/proposal|quote|colleague/);
  for (const rejected of [
    [customer, seller, turn(2, "customer", "Actually, don't email us.")],
    [customer, turn(1, "rep", "I might send an email.")],
    [turn(0, "customer", "Can we revisit that later?"), seller],
    [turn(0, "customer", "Please send us an email if approved."), seller],
  ])
    expect(checkedClause(claim, [0, 1], rejected)).toBe("");
});

it("does not recast possible forwarding as an agreed handoff in relative clauses", () => {
  const text = "You raised a proposal, which they agreed to forward.";
  const source = [
    turn(0, "rep", "May I send some information?"),
    turn(1, "customer", "I could pass that on to my boss."),
  ];
  expect(scopeAssent(text, [0, 1], source)).not.toContain("agreed to forward");
  expect(scopeAssent(text, [0, 1], [source[0], turn(1, "customer", "I will forward it.")])).toBe(
    text,
  );
});

import { meetingReview } from "../../../supabase/functions/_shared/coaching/joint-coach";

it("uses a visible scheduling exchange to guide practice without treating it as buyer assent", async () => {
  const source = [
    turn(0, "rep", "Are you available to meet next week?"),
    turn(1, "customer", "I can do Wednesday."),
  ];
  const ask = mock({ proof: [1, 0], action: "No agreement.", actionIds: [0, 1] });
  const r = await jointCoach(source, "Software", { anchors: [0, 1], final: [1] }, ask);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0][0].userPrompt).toContain('"scheduling":{"proposal":0,"preference":1}');
  expect(r.finding.next).toBe("No agreement.");
  expect(meetingReview(source, new Set([1]))).toBeUndefined();
  expect(
    meetingReview([...source, turn(2, "customer", "Actually, never mind.")], new Set([0, 1, 2])),
  ).toBeUndefined();
});
it.each([
  "I can do Tuesday if approved.",
  "My colleague is available on Monday.",
  "I can do Friday. Don't call me.",
  "Maybe I can do tomorrow.",
  "We can't meet on Tuesday.",
])("does not infer open discussion from %s", (text) => {
  expect(
    meetingReview(
      [turn(0, "rep", "When can we meet?"), turn(1, "customer", text)],
      new Set([0, 1]),
    ),
  ).toBeUndefined();
});

it("keeps the accepted meeting time without selecting a masked format for the buyer", () => {
  const claim = "The customer agreed to an online meeting at noon.";
  const source = [
    turn(0, "rep", "By phone or in person? How about [name]?"),
    turn(1, "customer", "That is fine."),
  ];
  const reviewed = scopeAssent(claim, [0, 1], source);
  expect(reviewed).toBe("The customer agreed to a meeting at noon.");
  expect(scopeAssent(reviewed, [0, 1], source)).toBe(reviewed);
  expect(scopeAssent(claim, [0, 1], [source[0], turn(1, "customer", "Online works for me.")])).toBe(
    claim,
  );
  expect(
    scopeAssent(
      claim,
      [0, 1, 2, 3],
      [...source, turn(2, "rep", "Online at noon?"), turn(3, "customer", "Yes.")],
    ),
  ).toBe(claim);
});

it.each([
  ["workflow", "handles this step today"],
  ["handoff", "between people or systems"],
  ["evidence", "check the result"],
  ["contingency", "respects the buyer’s limits"],
])(
  "accepts %s coaching in a single request without another script pass",
  async (advance, label) => {
    const ask = mock({
      practiceMode: "decision",
      advance,
      when: "If they need to compare service fees",
      follow: "What does your current provider review to verify those fees?",
    });
    const result = await jointCoach(call, "Payroll", brief, ask);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(result.practice?.check).toContain(label);
    expect(result.practice?.follow).toEqual(result.card.follow);
    expect(result.models).toHaveLength(1);
    expect(result.finding.actionEvidence).toEqual([1, 2]);
    const schema = ask.mock.calls[0][0].tool?.parameters.properties as {
      advance: { enum: string[] };
    };
    expect(schema.advance.enum).toContain(advance);
  },
);
it.each(["permission", "decision", "delivery", "stop"])(
  "preserves verified evidence and makes no post-edit request for %s",
  async (practiceMode) => {
    const ask = mock({
      practiceMode,
      advance: "constraint",
      follow: "What would you need a specialist to check before a comparison?",
    });
    const result = await jointCoach(call, "Payroll", brief, ask);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(result.finding.next).toBe(response.action);
    expect(result.card.next).toBe(result.finding.next);
    if (practiceMode === "stop") expect(result.practice).toBeNull();
  },
);
it("preserves the opt-out barrier without a second pass", async () => {
  const ask = mock({ practiceMode: "decision", advance: "workflow" });
  const result = await jointCoach(
    [...call, turn(4, "customer", "Please put me on your do not call list.")],
    "Payroll",
    brief,
    ask,
  );
  expect(result.practice).toBeNull();
  expect(ask).toHaveBeenCalledTimes(1);
});

const unsupportedHypothesis = {
  practiceMode: "decision",
  when: "If they mention part-time employees",
  follow: "How do you calculate those fees?",
};
const continuation = {
  when: "If they say onboarding fees vary",
  follow: "How are onboarding fees itemized on your statement?",
};
it("requests only an unsupported hypothetical, then validates the new pair without altering the evidence", async () => {
  const ask = mock(continuation).mockImplementationOnce(mock(unsupportedHypothesis));
  const r = await jointCoach(call, "Payroll", brief, ask);
  expect(ask.mock.calls.map(([o]) => o.tool?.name)).toEqual(["coach_exchange", "complete_branch"]);
  const req = ask.mock.calls[1][0];
  expect(req.userPrompt).not.toContain("part-time");
  expect(req.userPrompt).not.toContain("send an estimate");
  expect(req.singleAttempt).toBe(true);
  expect(req.timeoutMs).toBe(18000);
  expect(r.practice).toMatchObject(continuation);
  expect(r.finding.next).toBe(response.action);
  expect(r.finding.actionEvidence).toEqual([1, 2]);
});
it.each([
  "Would you like me to research this?",
  "What if I guarantee a discount?",
  "Who is eligible?",
  "How much is the $50 discount?",
])("rejects %s and keeps the original verified finding", async (follow) => {
  const ask = mock({ ...continuation, follow }).mockImplementationOnce(mock(unsupportedHypothesis));
  const r = await jointCoach(call, "Payroll", brief, ask);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(r.practice).toBeNull();
  expect(r.finding.next).toEqual(response.action);
});
it("never extends a stopped or deferred exercise and preserves evidence on timeout", async () => {
  for (const mode of ["stop", "permission", "relay", "delivery"]) {
    const ask = mock({ ...unsupportedHypothesis, practiceMode: mode });
    await jointCoach(call, "Payroll", brief, ask);
    expect(ask).toHaveBeenCalledTimes(1);
  }
  const ask = mock(continuation)
    .mockImplementationOnce(mock(unsupportedHypothesis))
    .mockRejectedValueOnce(Error("timeout"));
  const r = await jointCoach(call, "Payroll", brief, ask);
  expect(r.practice).toBeNull();
  expect(r.finding.actionEvidence).toEqual([1, 2]);
  expect(ask).toHaveBeenCalledTimes(2);
});
it.each([
  ["If they say, “Our fees vary.”", true],
  ['If they say, "Our fees vary."', true],
  ["If they say, “Our fees vary.", false],
  ["If they say, “We pay $900.”", false],
])("preserves quotation boundaries for %s", async (when, expected) => {
  const ask = mock({ ...continuation, when }).mockImplementationOnce(mock(unsupportedHypothesis));
  const r = await jointCoach(call, "Payroll", brief, ask);
  expect(!!r.practice).toEqual(expected);
  if (expected) expect(r.practice?.when).toEqual(when);
});

const priceConcern = "I'm worried about the subscription. The last system sat unused.";
const probe = "Is your concern the yearly fee or whether staff will use it?";
const probeSource = [
  turn(0, "customer", priceConcern),
  turn(1, "rep", probe),
  turn(2, "customer", "It's the second one."),
];
const probeBrief = { final: [2], anchors: [0], candidates: "" };
it("asks the independent reviewer about a skipped clarification without granting credit automatically", async () => {
  const ask = mock();
  const result = await jointCoach(probeSource, "Scheduling", probeBrief, ask);
  const header = JSON.parse((ask.mock.calls[0][0].userPrompt ?? "").split("\n")[0]);
  expect(header.candidates).toEqual(["C+1/0"]);
  expect(result.observations).toEqual([]);
  expect(result.withheld).toBe(1);
  const verified = {
    mark: "C+1/0",
    supported: true,
    rep: probe,
    buyer: priceConcern,
    question: probe,
    why: "Distinguishes cost from adoption risk.",
  };
  const check = async (item: typeof verified) =>
    (await jointCoach(probeSource, "Scheduling", probeBrief, mock({ verified: [item] })))
      .observations;
  expect(await check(verified)).toMatchObject([
    { key: "clarification", observed: true, anchor: 0 },
  ]);
  expect(await check({ ...verified, question: "Was it the budget?" })).toEqual([]);
  expect(await check({ ...verified, supported: false })).toEqual([]);
});
it.each([
  ["How much does it cost?", probe, ""],
  ["I'm not worried about the cost.", probe, ""],
  ["I am worried about the cost, please stop calling.", probe, ""],
  [priceConcern, "Can I send you our brochure?", ""],
  [priceConcern, "Is the meeting Tuesday or Wednesday?", ""],
  [priceConcern, probe, "C-1/0"],
  [priceConcern, probe, "C+1/0 C-1/0"],
  [priceConcern, probe, "C+1/2 C-1/0"],
  [priceConcern, probe, "C-1/2"],
  [priceConcern, probe, "C+1/4"],
  [priceConcern, probe, "C+1/2 C+1/2"],
])(
  "keeps exclusions and preexisting decisions for %s / %s / %s",
  async (buyer, rep, candidates) => {
    const ask = mock();
    await jointCoach(
      [turn(0, "customer", buyer), turn(1, "rep", rep), probeSource[2]],
      "Scheduling",
      { ...probeBrief, candidates },
      ask,
    );
    const header = JSON.parse((ask.mock.calls[0][0].userPrompt ?? "").split("\n")[0]);
    expect(header.candidates).toEqual(
      ["C-1/0", "C+1/2 C-1/0"].includes(candidates) ? ["C-1/0"] : [],
    );
  },
);

it.each([
  [turn(2, "unknown", "Possibly.")],
  [turn(2, "customer", "[omitted]")],
  [probeSource[2], turn(3, "customer", "Please stop calling.")],
])("does not repair a reversed mark with an unclear answer or a refusal", async (...tail) => {
  const ask = mock();
  await jointCoach(
    [...probeSource.slice(0, 2), ...tail],
    "Inventory",
    { ...probeBrief, candidates: "C+1/2" },
    ask,
  );
  expect(JSON.parse(ask.mock.calls[0][0].userPrompt!.split("\n")[0]).candidates).toEqual([]);
});

it.each(["D+2/3 N+10/11", "D+2/3 L-3/2 C+8/9 N+10/11"])(
  "preserves existing findings while reviewing a missing or mispaired clarification in %s",
  async (candidates) => {
    const pilot = [
      "Can we discuss inventory tracking?",
      "Sure.",
      "First, how do you track inventory today?",
      "We count it by hand and use a spreadsheet.",
      "How often do you count stock?",
      "Every Friday.",
      "Our scanner can update stock as it comes in.",
      priceConcern,
      probe,
      "Whether staff will use it.",
      "Can we meet Monday at ten to try the scanner?",
      "Monday at ten works. Please send me an invite.",
      "I'll send one today.",
    ].map((text, i) => turn(i, i % 2 === 0 ? "rep" : "customer", text));
    const prior = { final: [10, 11, 12], anchors: [2, 3, 10, 11], candidates };
    const finding = (mark: string, rep: number, buyer: number, question: string, why: string) => ({
      mark,
      rep: pilot[rep].text,
      buyer: pilot[buyer].text,
      question,
      why,
      supported: true,
    });
    const verified = [
      finding("D+2/3", 2, 3, "how do you track inventory today?", "Checks the existing process."),
      finding("N+10/11", 10, 11, "", "Buyer accepts a specific setup meeting."),
    ];
    const ask = mock({ verified });
    const result = await jointCoach(pilot, "Inventory", prior, ask);
    expect(JSON.parse((ask.mock.calls[0][0].userPrompt ?? "").split("\n")[0]).candidates).toEqual([
      "D+2/3",
      "N+10/11",
      "C+8/7",
    ]);
    expect(result.observations.map((o) => o.key)).toEqual(["discovery", "next-step"]);
    expect(result.withheld).toBe(1);
    const accepted = await jointCoach(
      pilot,
      "Inventory",
      prior,
      mock({
        verified: [
          ...verified,
          finding("C+8/7", 8, 7, probe, "Separates adoption risk from cost."),
        ],
      }),
    );
    expect(accepted.observations.map((o) => o.key)).toEqual([
      "discovery",
      "next-step",
      "clarification",
    ]);
    expect(accepted.withheld).toBe(0);
  },
);
