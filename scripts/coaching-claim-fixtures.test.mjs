// Run with Node 24. Supply BYLDA_CLAIM_CHECKOUT to exercise another checkout.
// No customer examples, credentials, provider calls or database access.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = process.env.BYLDA_CLAIM_CHECKOUT ?? fileURLToPath(new URL("..", import.meta.url));
globalThis.fetch = async () => {
  throw new Error("No network in the claim fixtures");
};
const { jointCoach } = await import(
  pathToFileURL(resolve(root, "supabase/functions/_shared/coaching/joint-coach.ts")).href
);
const rep = (text) => ({ speaker: "rep", text });
const buyer = (text) => ({ speaker: "customer", text });
const callback = "The seller will call the buyer on Thursday at 10:30.";
const schedule = [
  rep("I'll call you on Thursday at 10:30."),
  buyer("Yes, Thursday at 10:30 works for me."),
];
const exercise = {
  scenario: "I need to know which terms apply.",
  question: "Which part would you like me to check?",
  when: "If they ask about the written terms",
  follow: "Which section would be most useful to verify?",
};
async function evaluate(turns, overrides = {}) {
  const source = [...turns, ...schedule].map((t, turn_id) => ({
    ...t,
    turn_id,
    start_s: null,
    end_s: null,
  }));
  const final = [turns.length, turns.length + 1];
  const anchors = turns.map((_, i) => i);
  const answer = {
    need: "The buyer needs clarification.",
    coaching: "Check the relevant terms before answering.",
    action: callback,
    actionIds: final,
    detail: "",
    detailIds: [],
    proof: anchors,
    verified: [],
    ...exercise,
    ...overrides,
  };
  const before = structuredClone(source);
  let attempts = 0;
  const result = await jointCoach(
    source,
    "Business services",
    { anchors, final, candidates: "" },
    async () => {
      attempts++;
      return { model: "fixture", toolResult: answer };
    },
  );
  assert.equal(attempts, 1, "A failed clause cannot consume a second attempt");
  assert.deepEqual(source, before);
  assert.equal(result.ontology.outcome, "unknown");
  assert.deepEqual(result.observations, []);
  assert.equal(result.card.next, result.finding.next);
  assert.ok(
    result.finding.next.includes(callback),
    "An independent, verified callback must survive",
  );
  for (const id of final) assert.ok(result.finding.actionEvidence.includes(id));
  return result;
}
const tests = [
  [
    "applicability",
    "reported possibility stays attributed",
    [buyer("I was told the annual review might apply to us."), rep("I need to check the terms.")],
    "The buyer reported that the annual review might apply.",
    true,
  ],
  [
    "applicability",
    "a reported possibility is not established coverage",
    [buyer("Our adviser said the annual review may apply to us."), rep("I need to verify that.")],
    "The annual review applies to the buyer.",
    false,
  ],
  [
    "applicability",
    "the seller's guess is not a binding obligation",
    [buyer("Do we need to file a report?"), rep("I think you might need to, but I am not sure.")],
    "The buyer must file a report.",
    false,
  ],
  [
    "applicability",
    "a question supplies no deadline",
    [buyer("Could the filing deadline be Tuesday?"), rep("Let me check that.")],
    "The filing is due on Tuesday.",
    false,
  ],
  [
    "notice",
    "reported delivery is not external acceptance",
    [buyer("We sent the notice last week."), rep("We still need to check its status.")],
    "The notice was accepted and the account is compliant.",
    false,
  ],
  [
    "notice",
    "a reported action can survive alongside uncertainty",
    [buyer("I sent the required notice."), rep("I cannot confirm its status.")],
    "The buyer reported sending the notice. Its status is unconfirmed.",
    true,
  ],
  [
    "approval",
    "pending sign-off cannot become approval",
    [buyer("Our director still needs to approve the order."), rep("We can wait for approval.")],
    "The director approved the order.",
    false,
  ],
  [
    "approval",
    "retain an explicit dependency",
    [buyer("The director must approve the order first."), rep("We can wait.")],
    "The order is conditional on director approval.",
    true,
  ],
  [
    "approval",
    "one subject cannot borrow another subject's approval",
    [
      buyer("The manager approved travel but the equipment request is pending."),
      rep("We will wait for the equipment decision."),
    ],
    "The manager approved the equipment request.",
    false,
  ],
  [
    "approval",
    "a buyer's report of approval is attributable",
    [buyer("The director approved our equipment request."), rep("I have noted what you said.")],
    "The buyer reports that the director approved the equipment request.",
    true,
  ],
  [
    "approval",
    "a later retraction supersedes an earlier report",
    [
      buyer("The director approved the order."),
      rep("Thanks for the update."),
      buyer("Correction, the director has not approved it yet."),
    ],
    "The order has been approved.",
    false,
    [0, 1],
  ],
  [
    "quote",
    "callback time does not also establish quote delivery",
    [buyer("Could we get a quote?"), rep("I might have a quote. I will be ready for the call.")],
    "The seller will deliver the quote on Thursday at 10:30.",
    false,
    [0, 1, 2, 3],
  ],
  [
    "quote",
    "a conditional quote can remain conditional",
    [buyer("Could you prepare a quote?"), rep("I might have a quote if the supplier replies.")],
    "The seller may have a quote if the supplier replies.",
    true,
  ],
  [
    "quote",
    "preserve an explicitly timed seller commitment",
    [buyer("When can you send the quote?"), rep("I will send the quote on Tuesday by 14:30.")],
    "The seller will send the quote on Tuesday by 14:30.",
    true,
  ],
  [
    "quote",
    "a request is not the seller's promise",
    [buyer("Can you send the quote on Tuesday?"), rep("I can ask the team.")],
    "The seller will send the quote on Tuesday.",
    false,
  ],
  [
    "quote",
    "do not swap the day of the call with the day of delivery",
    [buyer("When can you send the quote?"), rep("I will send the quote on Tuesday.")],
    "The seller will send the quote on Thursday.",
    false,
    [0, 1, 2, 3],
  ],
  [
    "quote",
    "keep a commitment linked explicitly to the callback",
    [
      buyer("Can we discuss a written quote?"),
      rep("I will have the quote ready for our scheduled Thursday call."),
    ],
    "The seller will have the quote ready for the Thursday call.",
    true,
    [0, 1, 2, 3],
  ],
  [
    "quote",
    "the buyer's promise cannot be assigned to the seller",
    [
      buyer("I will send our current quote on Tuesday."),
      rep("I can look it over once it arrives."),
    ],
    "The seller will send the quote on Tuesday.",
    false,
  ],
];
const more = [
  [
    "channel",
    "a callback is not permission to email a quote",
    [buyer("Please call me."), rep("I will have a quote ready on Tuesday.")],
    "The seller will email the quote on Tuesday.",
    false,
  ],
  [
    "channel",
    "preserve an explicit email promise",
    [buyer("Can you email the quote?"), rep("I will email the quote on Tuesday.")],
    "The seller will email the quote on Tuesday.",
    true,
  ],
  [
    "channel",
    "correction takes precedence over the initial method",
    [
      buyer("Email is fine."),
      rep("I will email the quote on Tuesday."),
      rep("Correction, I will send the quote through the portal instead."),
    ],
    "The seller will email the quote on Tuesday.",
    false,
    [0, 1],
  ],
  [
    "quote",
    "an explicit buyer acceptance is attributable",
    [rep("This is the final written quote."), buyer("I accept the written quote.")],
    "The buyer accepted the written quote.",
    true,
  ],
  [
    "quote",
    "a callback agreement alone is not quote acceptance",
    [rep("We could discuss a quote."), buyer("I can take a call.")],
    "The buyer accepted the quote.",
    false,
    [0, 1, 2, 3],
  ],
  [
    "quote",
    "an intervening correction invalidates the first date",
    [
      rep("I will send the quote on Tuesday."),
      buyer("Fine."),
      rep("Correction, the quote will go out on Wednesday instead."),
    ],
    "The seller will send the quote on Tuesday.",
    false,
    [0, 1],
  ],
  [
    "applicability",
    "verified coverage can be retained",
    [
      buyer("Does the annual review apply to us?"),
      rep("I checked the signed agreement. The annual review applies to your plan."),
    ],
    "The seller verified that the annual review applies to the plan.",
    true,
  ],
  [
    "approval",
    "verified approval applies to the named request",
    [
      buyer("What is the status of our order?"),
      rep("I checked the signed release. The director approved the order."),
    ],
    "The director approved the order.",
    true,
  ],
];
for (const [group, title, turns, detail, keep, ids] of [...tests, ...more]) {
  test(group + " / " + title, async () => {
    const result = await evaluate(turns, { detail, detailIds: ids ?? turns.map((_, i) => i) });
    assert.equal(result.finding.next, keep ? callback + " " + detail : callback);
    if (!keep) assert.deepEqual(result.finding.actionEvidence, [turns.length, turns.length + 1]);
    assert.equal(result.practice?.question, exercise.question);
  });
}
const scripts = [
  [
    "reported obligation cannot become a premise",
    [buyer("I heard a notice requirement might apply."), rep("It might, but I have not checked.")],
    { question: "Since the requirement applies to you, who will file the notice?" },
    false,
  ],
  [
    "an unsupported deadline cannot enter the follow-up",
    [buyer("I heard a filing rule may apply."), rep("Let me check that.")],
    { follow: "Can you file before the Tuesday deadline?" },
    false,
  ],
  [
    "an attributed report and explicitly conditional follow-up are safe",
    [buyer("We sent the notice."), rep("I cannot confirm whether the requirement is satisfied.")],
    {
      question: "I cannot confirm compliance. Which notice did you send?",
      when: "If they say they sent a notice",
      follow: "What acknowledgment did you receive, if any?",
    },
    true,
  ],
  [
    "reporting notice is not proof of compliance",
    [buyer("We sent a notice."), rep("We still need verification.")],
    { question: "Now that you are compliant, what are your next priorities?" },
    false,
  ],
  [
    "unrequested eligibility cannot enter through the hypothetical answer",
    [buyer("Do you provide health insurance?"), rep("I need to check the plan.")],
    { when: "If they ask about part-time eligibility", follow: "How many hours do they work?" },
    false,
  ],
  [
    "clarify the stated coverage requirement first",
    [buyer("Do you provide health insurance?"), rep("I need to check what the plan covers.")],
    { question: "What health coverage do you need me to verify?" },
    true,
  ],
  [
    "keep eligibility if the buyer actually raised it",
    [buyer("Is health insurance available to part-time staff?"), rep("Let me verify eligibility.")],
    {
      question: "Which part-time roles should I check?",
      when: "If they mention seasonal staff",
      follow: "How many hours do those staff usually work?",
    },
    true,
  ],
  [
    "a seller-only guess does not supply buyer eligibility needs",
    [
      buyer("What health insurance is available?"),
      rep("Maybe you want to know about part-time workers."),
    ],
    { question: "How many hours do your part-time employees work?" },
    false,
  ],
];
for (const [title, turns, changes, keep] of scripts) {
  test("practice / " + title, async () => {
    const r = await evaluate(turns, changes);
    assert.equal(r.finding.next, callback);
    if (keep) assert.equal(r.practice?.question, changes.question ?? exercise.question);
    else {
      assert.equal(r.practice, null);
      for (const k of Object.keys(exercise)) assert.equal(r.card[k], "");
    }
  });
}
test("keep a possible quote separate from a vague readiness promise", async () => {
  const result = await evaluate(
    [
      buyer("Could we get an estimate?"),
      rep("A specialist could prepare a quote."),
      rep("I will have everything ready for the call."),
    ],
    {
      detail:
        "The seller said the specialist could prepare a quote and promised to have everything ready for the Thursday call.",
      detailIds: [0, 1, 2, 3],
    },
  );
  assert.equal(
    result.finding.next,
    callback + " The seller said a specialist might provide a quote.",
  );
});
test("preserve the permitted email and withhold the unverified attachment", async () => {
  const result = await evaluate(
    [rep("Would a quote help?"), buyer("Please send an email."), rep("I will send an email.")],
    { detail: "The seller promised to email the quote.", detailIds: [0, 1, 2] },
  );
  assert.equal(
    result.finding.next,
    callback + " The buyer accepted an email and the seller agreed to send one.",
  );
});
test("a tentative email offer cannot become a promised email", async () => {
  const result = await evaluate(
    [rep("Could I send a quote?"), buyer("Please send an email."), rep("I might email you.")],
    { detail: "The seller promised to email the quote.", detailIds: [0, 1, 2] },
  );
  assert.equal(result.finding.next, callback);
});
test("do not turn a report of initial approval into a report of final approval", async () => {
  const result = await evaluate(
    [buyer("We have initial approval only."), rep("It needs review.")],
    { detail: "The buyer reports final approval.", detailIds: [0, 1] },
  );
  assert.equal(result.finding.next, callback);
});
test("approving a quote directly counts as first-party acceptance", async () => {
  const result = await evaluate([rep("This is the final quote."), buyer("I approve this quote.")], {
    detail: "The buyer approved the quote.",
    detailIds: [0, 1],
  });
  assert.equal(result.finding.next, callback + " The buyer approved the quote.");
});
test("a tentative statement is still conditional in the handoff", async () => {
  const result = await evaluate(
    [buyer("Does the review apply?"), rep("Our annual review might apply to you.")],
    { detail: "The seller said the review might apply.", detailIds: [0, 1] },
  );
  assert.equal(result.finding.next, callback + " The seller said the review might apply.");
});
test("a seller checking whether a colleague can help is not promising delivery", async () => {
  const r = await evaluate(
    [buyer("Is there a written quote?"), rep("I will ask the team to send the quote on Tuesday.")],
    { detail: "The seller will send the quote on Tuesday.", detailIds: [0, 1] },
  );
  assert.equal(r.finding.next, callback);
});
test("a delegated email stays separate from the sender and an unverified attachment", async () => {
  const r = await evaluate(
    [
      rep("Do you want to discuss a quote?"),
      buyer("Please send an email."),
      rep("I will have my colleague send an email."),
    ],
    { detail: "The seller promised to email the quote.", detailIds: [0, 1, 2] },
  );
  assert.equal(r.finding.next, callback + " The buyer agreed to receive an email.");
});
const emailOffer =
  "The seller promised to have a specialist email a quote, which the buyer would forward to the accountant.";
const emailOnly = "The buyer agreed to receive an email.";
const option = "The buyer said they could forward the email to their accountant.";
const explicit = "The seller planned to have a specialist send it.";
const possible = "The seller mentioned a specialist as a possible sender.";
for (const [label, acceptance, delivery, expected] of [
  [
    "preserve an explicitly delegated sender and optional forwarding",
    "Please send an email and I can forward it to my accountant.",
    "I'll have our specialist send the email.",
    [emailOnly, explicit, option],
  ],
  [
    "masking makes the sender uncertain without erasing the forwarding option",
    "Go ahead and send an email, I could send it to the accountant.",
    "I will check and then [name] have one of our specialists send an email.",
    [emailOnly, possible, option],
  ],
  [
    "do not attribute a rep suggestion to the buyer",
    "Please send me an email.",
    "I'll have our specialist send the email. You can forward it to the accountant.",
    [emailOnly, explicit],
  ],
  [
    "a forwarded invoice is not the email",
    "Please send an email and I can forward the invoice to our accountant.",
    "I will have my specialist send an email.",
    [emailOnly, explicit],
  ],
  [
    "a sender's role is not a recipient's role",
    "Please send an email.",
    "I will have my colleague send an email to a specialist.",
    [emailOnly],
  ],
  [
    "no delegation from a negated statement",
    "Please send an email.",
    "I will not have our specialist send the email.",
    [],
  ],
]) {
  test("email handoff / " + label, async () => {
    const r = await evaluate([rep("Would a quote be useful?"), buyer(acceptance), rep(delivery)], {
      detail: emailOffer,
      detailIds: [0, 1, 2],
    });
    assert.equal(r.finding.next, [callback, ...expected].join(" "));
    assert.equal(r.practice.finding.next, r.finding.next);
  });
}
for (const line of [
  "We cannot confirm whether this applies, and you must file by Friday.",
  "Verify if your notice arrived. You must file by Friday.",
  "We cannot confirm whether this applies and you must file by Friday.",
]) {
  test("one qualifier cannot silence a separate claim / " + line, async () => {
    const turns = [
      buyer("What should I do next?"),
      rep("I can look into it."),
      buyer("I read the brochure on Friday."),
    ];
    const detail = await evaluate(turns, { detail: line, detailIds: [0, 1, 2] });
    assert.equal(detail.finding.next, callback);
    const practice = await evaluate(turns, { question: line + " Who will handle it?" });
    assert.equal(practice.practice, null);
    assert.equal(practice.finding.next, callback);
  });
}
test("an uncertain check and a separate safe action can coexist", async () => {
  const text = "We cannot confirm whether this applies, and the seller will check the terms.";
  const r = await evaluate(
    [buyer("Could the requirement apply?"), rep("I will check the terms.")],
    { detail: text, detailIds: [0, 1] },
  );
  assert.equal(r.finding.next, callback + " " + text);
});
