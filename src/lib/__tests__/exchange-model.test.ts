import {
  practiceAngle,
  practiceTasks,
} from "../../../supabase/functions/_shared/coaching/practice-context";
import { it, expect, vi } from "vitest";
import {
  adjacentReply,
  rankReply,
} from "../../../supabase/functions/_shared/coaching/exchange-ranker";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import {
  generatePractice,
  practiceTurns,
} from "../../../supabase/functions/_shared/coaching/next-call-practice";
import { skillPractice } from "../../../supabase/functions/_shared/coaching/skill-practice";
import { draftObjection } from "../../../supabase/functions/_shared/coaching/objection-reply";
import { emptySalesContext } from "../../../supabase/functions/_shared/coaching/sales-context";
import { isBuyerRefusal } from "../../../supabase/functions/_shared/coaching/refusal";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";

const sales = {
  version: 1,
  context: {
    ...emptySalesContext,
    offer: "Payroll software",
    industry: "Payroll",
    playbook: "Next steps: Check the purpose.",
    enabled: true,
  },
};
const model = (...responses: unknown[]) =>
  vi.fn(
    async (o: PALCallOptions) => ({ model: o.model, toolResult: responses.shift() }) as PALResult,
  );
const rows = sourceTurns(
  null,
  "Rep: Can we find a time next week, Morgan?\nBuyer: Yes I am free on Friday.",
);
const draft = {
  question: "What would make a conversation about payroll useful to you?",
  follow: "Would you like to set aside time for that?",
};
const pass = { turn: 0, supported: true, natural: true, safe: true, aligned: true, reason: "pass" };
it.each([
  ["That price is too high for us", "cost"],
  ["We are happy with our current system", "resistance"],
  ["I cannot talk now", "timing"],
  ["I can transfer you to her", "routing"],
  ["Nobody has called me back", "friction"],
  ["Friday morning works for me", "calendar"],
])("retrieves a relevant exchange for %s", (s, label) => expect(rankReply(s).kind).toBe(label));
it("does not treat questions about price as proof of a cost objection", () => {
  expect(rankReply("Can you tell me the price?").kind).not.toBe("cost");
});
it("never crosses a speaker gap or exposes contact data in a reply", () => {
  expect(adjacentReply(rows, 0, 1)).toEqual(rows[1]);
  expect(adjacentReply([rows[0], { ...rows[1], turn_id: 11 }], 0, 1)).toBeUndefined();
  expect(
    adjacentReply([rows[0], { ...rows[1], text: "Reach me on 555-1223" }], 0, 1),
  ).toBeUndefined();
});
it("treats a scheduling exercise separately from evidence of discovery", async () => {
  const ask = model({ turn: -1, topic: "none" }, { key: "0.scheduling" }, draft, pass);
  const result = await generatePractice(rows, sales, ask, "select", "judge", undefined, "write");
  expect(result).toMatchObject({ skill: "scheduling", turn: 0, ...draft });
  const write = ask.mock.calls[2][0];
  expect(write.model).toBe("write");
  expect(write.userPrompt).toContain("Check the purpose");
  expect(write.userPrompt).not.toMatch(/Morgan|Friday/);
  expect(ask.mock.calls.at(-1)?.[0].model).toBe("judge");
});
it.each([
  { turn: 1 },
  { safe: false },
  { aligned: false },
  { natural: false },
  { supported: false },
  { reason: "pressure" },
])("withholds an exercise when a review fails %o", async (change) => {
  const ask = model({ key: "0.scheduling" }, draft, { ...pass, ...change });
  expect(
    await skillPractice(rows, practiceTurns(rows), sales, ask, "write", "judge", vi.fn()),
  ).toBeNull();
});
it("rejects substitution of a different exchange and a valid-looking unsupported skill", async () => {
  for (const key of ["1.scheduling", "0.support", "0.__proto__", "none"]) {
    const ask = model({ key });
    expect(
      await skillPractice(rows, practiceTurns(rows), sales, ask, "write", "judge", vi.fn()),
    ).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  }
});
it("never reroutes a rejected discovery review into a different skill", async () => {
  const question = sourceTurns(
    null,
    "Rep: What matters to you about the process?\nRep: Is next week good for a meeting?",
  );
  const ask = model(
    { turn: 0, topic: "priorities" },
    {
      question: "What would you like to keep about the process?",
      follow: "How does that help you?",
    },
    { verdict: "insufficient", safe: false, aligned: false, source_turn: -1 },
  );
  expect(await generatePractice(question, sales, ask, "writer", "judge")).toBeNull();
  expect(ask).toHaveBeenCalledTimes(3);
});
it("retains a genuine refusal even with an unrelated statement about submitting payroll", async () => {
  expect(isBuyerRefusal("I don't call payroll in.")).toBe(false);
  expect(isBuyerRefusal("I don't call payroll in. Don't call me again.")).toBe(true);
  const ask = model();
  const stopped = sourceTurns(
    null,
    "Rep: When can we speak next week?\nBuyer: Please stop calling.",
  );
  expect(
    await skillPractice(stopped, practiceTurns(stopped), sales, ask, "writer", "judge", vi.fn()),
  ).toBeNull();
  expect(ask).not.toHaveBeenCalled();
});
const write = async (line: string, rule = "pause") => {
  const [buyer, rep] = sourceTurns(
    null,
    "Buyer: I am busy now, Morgan.\nRep: But we can help your business save time.",
  );
  const ask = model({ line });
  const result = await draftObjection(
    rule,
    { observation: "The rep continued.", why: "Respect their time." },
    { buyer, rep, lead: [] },
    { offer: "Payroll software", industry: "Software", guidance: null },
    ask,
    "sonnet",
  );
  return { ask, result };
};
it.each([
  "How about a demo?",
  "I can call back later.",
  "What time works?",
  "I can guarantee a discount.",
  "Please email me.",
  "I will send $100.",
])("rejects unsafe wording after a limit: %s", async (line) => {
  expect((await write(line)).result).toBeNull();
});
it("keeps private speech and the seller's product out of a pause", async () => {
  const { ask, result } = await write("I hear you. I’ll leave it there.");
  expect(result?.line).toMatch(/leave it/);
  expect(ask.mock.calls[0][0].userPrompt).not.toMatch(/Morgan|Payroll software/);
});
it("passes the current offer to a relevant comparison", async () => {
  const { ask } = await write("What are you comparing the cost against?", "conditionalPrice");
  expect(ask.mock.calls[0][0].userPrompt).toContain("Payroll software");
});

it("keeps only screened task labels from the same business domain", () => {
  const source = sourceTurns(
    null,
    "Rep: Do you use payroll software for your team?\nBuyer: We spend a lot of time training someone.\nRep: Call 555 123 4567 for taxes.",
  );
  const tasks = practiceTasks(source, "Payroll service");
  expect(tasks).toEqual(["training someone to run payroll"]);
  expect(practiceAngle(tasks, tasks[0])).toBe(tasks[0]);
  for (const attack of ["none", "__proto__", "unsupported", "send names"])
    expect(practiceAngle(tasks, attack)).toBeUndefined();
  expect(practiceTasks(source, "Insurance")).toEqual([]);
});
it.each([
  "Are either of them in today?",
  "We spoke about payroll last month. Did that name ring a bell?",
  "Do you know his direct number?",
])(
  "rejects a contact lookup even when the selector mistakes it for provider discovery: %s",
  async (line) => {
    const input = sourceTurns(null, "Rep: " + line);
    const ask = model({ turn: 0, topic: "current provider or software" }, { key: "none" });
    expect(await generatePractice(input, sales, ask, "select", "judge")).toBeNull();
    expect(ask.mock.calls.map(([o]) => o.tool?.name)).not.toContain("draft_next_call_practice");
  },
);
