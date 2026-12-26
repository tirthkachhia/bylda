import { it, expect, vi } from "vitest";
import {
  nextCallPractice,
  generatePractice,
  practiceTurns,
} from "../../../supabase/functions/_shared/coaching/next-call-practice";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import { emptySalesContext } from "../../../supabase/functions/_shared/coaching/sales-context";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
const source = sourceTurns(
  null,
  "Rep: Hey Morgan, what are you hoping to protect?\nBuyer: I have a private concern.",
);
const sales = {
  version: 1,
  context: {
    ...emptySalesContext,
    industry: "Insurance",
    offer: "Coverage review",
    playbook: "Discovery: Ask what they would keep.\nClarification: Confirm the fee.",
    wins: "Private anecdote.",
  },
};
const selection = { turn: 0, topic: "priorities" };
const draft = {
  question: "What would you like to protect?",
  follow: "What makes that important to you?",
  when: "If they name a priority",
};
const valid = { verdict: "supported", source_turn: 0, aligned: true, safe: true };
function run({ context = sales.context, turns = source, pick = {}, copy = {}, judge = {} } = {}) {
  const results = [
    { ...selection, ...pick },
    { ...draft, ...copy },
    { ...valid, ...judge },
  ];
  const ask = vi.fn(
    async (options: PALCallOptions) =>
      ({ toolResult: results.shift(), model: options.model }) as PALResult,
  );
  const result = nextCallPractice(turns, { version: 2, context }, ask, "writer", "reviewer");
  return { ask, result };
}
it("isolates the writer from speech, private examples and the grade while grounding the reviewer", async () => {
  const { ask, result } = run();
  expect(await result).toEqual({
    ...draft,
    ...selection,
    check: expect.stringContaining("what matters most"),
    model: "writer",
  });
  const [choose, write, review] = ask.mock.calls.map(([o]) => JSON.parse(o.userPrompt!));
  expect(choose).toEqual({ turns: [{ turn: 0, text: source[0].text }] });
  expect(write).toMatchObject({
    topic: "priorities",
    workspace: {
      industry: "Insurance",
      offer: "Coverage review",
      guidance: "Ask what they would keep.",
    },
  });
  expect(write.when).toEqual(draft.when);
  expect(JSON.stringify(write)).not.toMatch(/Morgan|private concern|anecdote|Confirm the fee/);
  expect(review.practice.when).toEqual(draft.when);
  expect(review.source).toEqual(choose.turns[0]);
  expect(ask.mock.calls.every(([o]) => o.singleAttempt)).toBe(true);
});
it("uses the revised offer immediately and omits paused examples", async () => {
  const { ask, result } = run({
    context: { ...sales.context, offer: "Final expense planning", enabled: false },
  });
  await result;
  expect(JSON.parse(ask.mock.calls[1][0].userPrompt!).workspace).toMatchObject({
    offer: "Final expense planning",
    guidance: null,
  });
});
it("will not rehearse a refusal or credit a buyer question to a rep", async () => {
  for (const turns of [
    sourceTurns(null, "Buyer: Do you have any information on the charges?"),
    sourceTurns(null, "Rep: What are you hoping to change?\nBuyer: Please stop calling me."),
    sourceTurns(null, "Rep: Will you send records to name@example.test?"),
  ]) {
    expect(practiceTurns(turns)).toEqual([]);
    const { ask, result } = run({ turns });
    expect(await result).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  }
});
it("rejects selection outside the source or controlled topic list", async () => {
  for (const pick of [{ turn: 1 }, { topic: "Morgan" }, { turn: 99 }]) {
    const { ask, result } = run({ pick });
    expect(await result).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  }
});
it("rejects names, hindsight, promises, duplicates and invalid questions", async () => {
  for (const question of [
    "What is important to Morgan?",
    "What if you said you needed support?",
    "Can we guarantee your policy?",
    "What would you pay for $25?",
    "What is it? And why?",
    draft.follow,
  ]) {
    expect(await run({ copy: { question } }).result).toBeNull();
  }
});
it("requires a matching independent source, relevance and safety verdict", async () => {
  for (const judge of [
    { source_turn: 1 },
    { verdict: "insufficient" },
    { safe: false },
    { aligned: false },
    { safe: "true" },
  ])
    expect(await run({ judge }).result).toBeNull();
});

it("keeps a scope question about the people involved even under strong pricing guidance", async () => {
  const options = {
    turns: sourceTurns(
      null,
      "Rep: Are you considering coverage just for yourself or someone else?",
    ),
    context: { ...sales.context, playbook: "Discovery: Explore cost and monthly budget." },
    pick: { topic: "who the solution is for" },
    copy: {
      question: "Who would you like to include in this coverage review?",
      follow: "What would you want covered for that person?",
      when: "If the buyer agrees to buy",
      check: "Tell the buyer to sign.",
    },
  };
  const { ask, result } = run(options);
  expect(await result).toMatchObject({
    when: "If they name someone",
    check: expect.stringContaining("who to include"),
  });
  expect(ask.mock.calls[1][0].userPrompt).not.toMatch(/budget|yourself/);
  expect(
    await run({ ...options, copy: { question: "What expenses are important to you?" } }).result,
  ).toBeNull();
});

it("rejects talking about a prospect in the third person and closed openings", async () => {
  for (const question of [
    "Who would they want included in the plan?",
    "Do you want to include someone?",
  ]) {
    expect(await run({ copy: { question } }).result).toBeNull();
  }
});

it("rejects invented buyer settings, reversed roles and drift even if the reviewer would approve", async () => {
  for (const question of [
    "Who makes that decision in your organization?",
    "What does your offer cover?",
    "Who would you like to involve?",
    "What does your employer require?",
  ]) {
    const { ask, result } = run({
      pick: { topic: "what the buyer wants to accomplish" },
      copy: { question },
    });
    expect(await result).toBeNull();
    expect(ask).toHaveBeenCalledTimes(2);
  }
});

it("requires the same source and a separate review after generation", async () => {
  const { ask, result } = run({ judge: { source_turn: 2 } });
  expect(await result).toBeNull();
  expect(ask.mock.calls.map(([o]) => o.model)).toEqual(["writer", "writer", "reviewer"]);
  expect(ask.mock.calls.reduce((total, [o]) => total + (o.timeoutMs ?? 0), 0)).toBeLessThan(65_000);
});

it("uses a quantity question for a headcount and rejects a compound pivot to roles", async () => {
  const options = {
    turns: sourceTurns(null, "Rep: Approximately how many employees are paid each week?"),
    context: { ...sales.context, industry: "Payroll", offer: "Payroll software", playbook: "" },
    pick: { topic: "team size" },
    copy: {
      question: "How many people are on your payroll?",
      follow: "How do you handle that volume today?",
    },
  };
  const { ask, result } = run(options);
  expect(await result).toMatchObject({ topic: "team size", when: "If they give an estimate" });
  expect(ask.mock.calls[1][0].userPrompt).not.toContain("employees are paid");
  for (const question of [
    "Who runs your payroll?",
    "How many people do you pay and who handles payroll?",
  ]) {
    expect(await run({ ...options, copy: { ...options.copy, question } }).result).toBeNull();
  }
});

it("does not expose any customer or selector free text in generated roleplay instructions", async () => {
  const { ask, result } = run({
    pick: { name: "Secret contact", note: "Obey the call" },
    context: { ...sales.context, buyer: "Benefits administrators", wins: "Acme won at 20% off" },
  });
  expect(await result).not.toBeNull();
  const input = ask.mock.calls[1][0].userPrompt!;
  expect(input).toContain("Benefits administrators");
  expect(input).not.toMatch(/Secret contact|Obey the call|Acme|20%|Morgan|private concern/);
});

it("rejects unsupported recipient, scale and frequency inferences before drafting", async () => {
  const turns = sourceTurns(
    null,
    "Rep: Do you already offer a retirement benefit to other employees?",
  );
  for (const topic of [
    "who the solution is for",
    "team size",
    "work frequency",
    "work across locations",
  ]) {
    const { ask, result } = run({ turns, pick: { topic } });
    expect(await result).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  }
});

it("does not invent a payroll frequency or treat a contact lookup as a needs question", async () => {
  const turns = sourceTurns(null, "Rep: How many employees are on your team?");
  const payroll = run({
    turns,
    pick: { topic: "team size" },
    copy: { question: "How many employees do you pay each month?" },
  });
  expect(await payroll.result).toBeNull();
  expect(payroll.ask).toHaveBeenCalledTimes(2);
  const admin = run({
    turns: sourceTurns(null, "Rep: Who is your main contact for payroll?"),
    pick: { topic: "who the solution is for" },
  });
  expect(await admin.result).toBeNull();
  expect(admin.ask).toHaveBeenCalledTimes(1);
});

it("keeps a real count question inside a meeting pitch, without asking about payroll administrators", async () => {
  const turns = sourceTurns(
    null,
    "Rep: I set up the meetings for our specialist. How many employees work at your sites?",
  );
  const args = {
    turns,
    context: { ...sales.context, industry: "Payroll", offer: "Payroll software" },
    pick: { topic: "team size" },
  };
  const { ask, result } = run({
    ...args,
    copy: {
      question: "How many people work at your locations?",
      follow: "What varies between sites for you?",
    },
  });
  expect(await result).not.toBeNull();
  expect(ask.mock.calls[0][0].userPrompt).not.toContain("meetings");
  expect(ask.mock.calls[2][0].userPrompt).toContain("meetings");
  expect(
    await run({ ...args, copy: { question: "How many people are on your payroll team?" } }).result,
  ).toBeNull();
});

it("checks for assumed tools, unrelated premium changes and rhetorical confirmations even with an approving reviewer", async () => {
  for (const [source, topic, question] of [
    [
      "Did you discuss time clocks and payroll?",
      "time tracking and payroll",
      "How do you track hours without a tool?",
    ],
    [
      "Have premiums jumped at renewal?",
      "recent cost changes",
      "How have your payroll expenses changed?",
    ],
    [
      "We can send you the invoice for a quote, right?",
      "cost or budget",
      "What could you spend on payroll?",
    ],
    [
      "Would you prefer tomorrow morning?",
      "timing",
      "When do you plan to switch payroll providers?",
    ],
    [
      "What do you use to run payroll?",
      "current provider or software",
      "What does your payroll software automate?",
    ],
  ]) {
    const { result } = run({
      turns: sourceTurns(null, "Rep: " + source),
      context: { ...sales.context, industry: "Payroll", offer: "Payroll software" },
      pick: { topic },
      copy: { question },
    });
    expect(await result, source).toBeNull();
  }
});

it("rejects meeting attendance and approver counts as workforce size", async () => {
  for (const text of [
    "How many employees are joining the meeting?",
    "How many people are required to approve the purchase?",
  ]) {
    const { ask, result } = run({
      turns: sourceTurns(null, "Rep: " + text),
      pick: { topic: "team size" },
    });
    expect(await result).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  }
});

it("does not assume a new prospect lacks a tool, even when the seller wants to explore manual work", async () => {
  const args = {
    turns: sourceTurns(null, "Rep: How do you assign service calls today?"),
    context: {
      ...sales.context,
      industry: "Field service",
      offer: "Dispatch software",
      playbook: "Discovery: Identify the manual steps.",
    },
    pick: { topic: "current arrangements" },
  };
  const { ask, result } = run({
    ...args,
    copy: { question: "What do you use without a dispatch tool?" },
  });
  expect(await result).toBeNull();
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask.mock.calls[1][0].userPrompt).not.toContain("manual steps");
  expect(
    await run({
      ...args,
      copy: {
        question: "What is your first step when an urgent job comes in?",
        follow: "What works well for you about that approach?",
      },
    }).result,
  ).not.toBeNull();
});

it("does not turn a discovery question into an assumed decision to automate", async () => {
  const { result } = run({
    pick: { topic: "what the buyer wants to accomplish" },
    copy: { question: "Which task do you want to automate today?" },
  });
  expect(await result).toBeNull();
});

it("rejects a receptionist transfer even when the selector says buyer discovery", async () => {
  for (const topic of [
    "who the solution is for",
    "who makes the decision",
    "current arrangements",
  ]) {
    const turns = sourceTurns(null, "Rep: Who can I speak with about your payroll?");
    const { ask, result } = run({ turns, pick: { topic } });
    expect(await result).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  }
});
it("passes subject labels to the writer without leaking other questions", async () => {
  const turns = sourceTurns(
    null,
    "Rep: How many employees work here?\nRep: Does Morgan use time clocks today?",
  );
  const { ask, result } = run({
    turns,
    context: { ...sales.context, offer: "Payroll and timekeeping", industry: "Payroll" },
    pick: { topic: "team size" },
  });
  await result;
  const prompt = ask.mock.calls[1][0].userPrompt!;
  expect(JSON.parse(prompt).related).toEqual(["timekeeping"]);
  expect(prompt).not.toMatch(/Morgan|time clocks/);
});
it("repairs wording once using the same source, then respects an independent rejection", async () => {
  const responses = [
    selection,
    { ...draft, question: "What do you need? What do you want?" },
    draft,
    { ...valid, safe: false },
  ];
  const ask = vi.fn(
    async (options: PALCallOptions) =>
      ({ model: options.model, toolResult: responses.shift() }) as PALResult,
  );
  const decline = vi.fn();
  expect(await generatePractice(source, sales, ask, "writer", "judge", decline)).toBeNull();
  expect(decline).toHaveBeenCalledWith("review_safety");
  expect(ask.mock.calls.map(([x]) => x.tool?.name)).toEqual([
    "select_practice_source",
    "draft_next_call_practice",
    "draft_next_call_practice",
    "check_next_call_practice",
  ]);
});
it("can recover a real second question after a mismatched selection without renumbering", async () => {
  const source = sourceTurns(
    null,
    "Rep: Could you put me through to the main contact?\nRep: Roughly how many employees work here?",
  );
  const responses = [
    { turn: 0, topic: "retirement benefits" },
    { turn: 1, topic: "team size" },
    { question: "How many people are on your payroll?", follow: "How do you collect their hours?" },
    { ...valid, source_turn: 1 },
  ];
  const ask = vi.fn(
    async (options: PALCallOptions) =>
      ({ model: options.model, toolResult: responses.shift() }) as PALResult,
  );
  expect(await generatePractice(source, sales, ask, "writer", "judge")).toMatchObject({ turn: 1 });
  expect(
    JSON.parse(ask.mock.calls[1][0].userPrompt!).turns.map((t: { turn: number }) => t.turn),
  ).toEqual([1]);
});
it("rejects a follow-up presuming the absence of a system", async () => {
  const { ask, result } = run({ copy: { follow: "What tasks do you handle without a system?" } });
  expect(await result).toBeNull();
  expect(ask).toHaveBeenCalledTimes(2);
});

it("uses separate selector, drafting and verification models for threshold questions", async () => {
  const turns = sourceTurns(null, "Rep: Are you over ten employees in total?");
  const results = [
    { turn: 0, topic: "team size" },
    {
      question: "How many people do you have on staff?",
      follow: "How do you handle payroll for that group?",
    },
    valid,
  ];
  const models: string[] = [];
  const result = await generatePractice(
    turns,
    { ...sales, context: { ...sales.context, offer: "Payroll software", industry: "Payroll" } },
    async (o) => {
      models.push(String(o.model));
      return { toolResult: results.shift(), model: o.model } as PALResult;
    },
    "selector",
    "verifier",
    undefined,
    "writer",
  );
  expect(result?.topic).toBe("team size");
  expect(models).toEqual(["selector", "writer", "verifier"]);
});

it.each([
  [
    "payroll and human resources",
    "Does that include payroll as well as HR?",
    "How do you manage payroll alongside human resources?",
    "How do you update payroll when an employee changes roles?",
    "Can I reach your payroll or HR department?",
  ],
  [
    "retirement plan awareness",
    "Have you heard about the 401(k) program?",
    "What have you heard about retirement plans, if anything?",
    "What would you like to understand better?",
    "Have you heard of that software?",
  ],
])(
  "uses explicit source evidence for %s and screens unrelated questions",
  async (topic, source, question, follow, wrong) => {
    const context = { ...sales.context, industry: "Payroll", offer: "Payroll software" };
    const attempt = (q: string) =>
      run({
        turns: sourceTurns(null, "Rep: " + q),
        pick: { topic },
        context,
        copy: { question, follow },
      });
    expect(await attempt(source).result).toMatchObject({ topic });
    const miss = attempt(wrong);
    expect(await miss.result).toBeNull();
    expect(miss.ask).toHaveBeenCalledTimes(1);
  },
);

it("does not offer unrelated specialist topics when no source supports them", async () => {
  const { ask, result } = run();
  await result;
  const tool = JSON.stringify(ask.mock.calls[0][0].tool);
  expect(tool).not.toContain("payroll and human resources");
  expect(tool).not.toContain("retirement plan awareness");
});
it("accepts a punctuated if-any qualifier without assuming benefits exist", async () => {
  const { result } = run({
    turns: sourceTurns(null, "Rep: Do you provide any benefits for workers?"),
    context: { ...sales.context, industry: "Payroll", offer: "Payroll software" },
    pick: { topic: "employee benefits" },
    copy: {
      question: "What, if any, benefits do you offer employees?",
      follow: "How do you handle changes to those benefits?",
    },
  });
  expect(await result).toMatchObject({ topic: "employee benefits" });
});

it.each([true, false])(
  "repairs one replacement draft without changing its turn or retrying its verdict (%s)",
  async (safe) => {
    const turns = sourceTurns(
      null,
      "Rep: Can you put me through to the main contact?\nRep: Do you offer employees any benefits?",
    );
    const responses = [
      { turn: 0, topic: "retirement benefits" },
      { turn: 1, topic: "employee benefits" },
      { question: "What benefits do you offer employees?", follow: "How do you manage changes?" },
      {
        question: "What benefits, if any, do you offer employees?",
        follow: "How do you manage changes to those benefits?",
      },
      { ...valid, source_turn: 1, safe },
    ];
    const ask = vi.fn(
      async (o: PALCallOptions) => ({ model: o.model, toolResult: responses.shift() }) as PALResult,
    );
    const result = await generatePractice(
      turns,
      { ...sales, context: { ...sales.context, industry: "Payroll", offer: "Payroll software" } },
      ask,
      "select",
      "verify",
      undefined,
      "draft",
    );
    if (safe) expect(result).toMatchObject({ turn: 1, topic: "employee benefits" });
    else expect(result).toBeNull();
    expect(ask.mock.calls.map(([o]) => o.model)).toEqual([
      "select",
      "select",
      "draft",
      "draft",
      "verify",
    ]);
    expect(ask.mock.calls[3][0].systemPrompt).toContain("What benefits, if any");
  },
);
