// Offline contract tests for the two public guards, with synthetic turns only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = process.env.BYLDA_CLAIM_CHECKOUT ?? fileURLToPath(new URL("..", import.meta.url));
globalThis.fetch = async () => {
  throw Error("No network");
};
const moduleFor = (file) =>
  import(pathToFileURL(resolve(root, "supabase/functions/_shared/coaching/" + file + ".ts")).href);
const { supportedTerms, supportedPractice } = await moduleFor("claim-support");
const { checkedClause } = await moduleFor("joint-coach");
const seller = "The seller will email the contract on Friday.";
const mgr = "The manager will send the contract today.";
const mail = "I will email the contract on Friday.";
const task = "What should I do next?";
const empty = ["I can look into it.", task];
const cases = [
  [
    "quoted promise cannot become direct",
    mgr,
    ["The buyer said the manager will send the contract today."],
    false,
  ],
  [
    "conditional first-person",
    "The seller will send the contract.",
    ["If legal signs off, I'll send the contract."],
    false,
  ],
  [
    "conditional after",
    "The seller will send the contract.",
    ["I'll send the contract after you sign the forms."],
    false,
  ],
  [
    "negative prefix cannot mask an independent obligation",
    "I cannot promise pricing, and the manager will send the contract today.",
    empty,
    false,
  ],
  [
    "qualifier plus confirmed obligation",
    "I cannot promise pricing, and the manager will send the contract today.",
    ["The manager will send the contract today."],
    true,
  ],
  [
    "impermissible time substitution",
    "The seller will send the contract on Friday.",
    ["I will send the contract by Friday."],
    false,
  ],
  ["unverified completed transfer", "The buyer transferred the deposit.", empty, false],
  [
    "completed purchase",
    "The buyer purchased the license.",
    ["Thanks.", "I purchased the license."],
    true,
  ],
  [
    "sender not recipient",
    "The seller will send the contract to the director.",
    ["I will send the contract to the manager."],
    false,
  ],
  [
    "sender and recipient",
    "The seller will send the contract to the director.",
    ["I will send the contract to our director."],
    true,
  ],
  [
    "amount",
    "The buyer will pay the deposit of $200.",
    ["The deposit can be $200.", "I will pay the deposit of $100."],
    false,
  ],
  [
    "exact amount",
    "The buyer will pay the deposit of $200.",
    ["Fine.", "I will pay the deposit of $200."],
    true,
  ],
  [
    "conditional offer",
    "The seller will give a discount.",
    ["I will give a discount subject to approval."],
    false,
  ],
  [
    "tentative verifier",
    "The seller will sign the agreement.",
    ["I'll find out if we can sign the agreement."],
    false,
  ],
  [
    "unsupported future decision",
    "The manager will approve the order.",
    ["The manager is considering approval of the order."],
    false,
  ],
  [
    "actor correction within a turn",
    seller,
    [mail + " Actually, I will email the contract on Monday instead."],
    false,
  ],
  [
    "approval plan",
    "The manager will approve the order.",
    ["Our manager will approve the order."],
    true,
  ],
  [
    "counterparty change",
    "The manager will send the contract today.",
    ["I will ask our manager to send the contract today."],
    false,
  ],
  [
    "refund via another channel",
    "The seller will refund the payment by check.",
    ["I will refund the payment via the portal."],
    false,
  ],
  [
    "discount rate",
    "The seller will apply a 20% discount.",
    ["I will apply a 20% discount."],
    true,
  ],
  [
    "named channel",
    "The seller will send the contract via WhatsApp.",
    ["I'll send the contract via email."],
    false,
  ],
  [
    "repeated subject",
    "The seller will send the contract and the manager will send the invoice.",
    ["I'll send the contract. Our manager will send the invoice."],
    true,
  ],
  [
    "timing confirmed on another object",
    "The seller will send the contract by 5 pm.",
    ["I will send the contract and deliver the invoice by 5 pm."],
    false,
  ],
  [
    "first-person permission without a commitment",
    "The seller will email the contract on Friday.",
    ["I'm happy to do that.", "You may email the contract on Friday."],
    false,
  ],
  ["unsupported trial end", "The seller will end the trial tomorrow.", empty, false],
  ["plan in a question", "Would you like me to send the contract?", empty, true],
  [
    "unrelated question does not excuse a promise",
    "I'll send the contract on Friday. What else do you need?",
    empty,
    false,
  ],
  [
    "first person legal subject",
    "Our legal team will send the agreement.",
    ["The sales team will send the agreement."],
    false,
  ],
  [
    "correct first person legal subject",
    "Our legal team will send the agreement.",
    ["The legal team will send the agreement."],
    true,
  ],
  [
    "unrelated approval",
    "We can ask about pricing. The manager will sign the contract.",
    ["I will ask about pricing."],
    false,
  ],
  ["separate fee", "The seller will waive the service fee.", ["I will waive the late fee."], false],
  ["unsupported setup commitment", "The seller will set up the trial.", empty, false],
  [
    "exact debit",
    "The seller will charge the card tomorrow.",
    ["We will charge the card tomorrow."],
    true,
  ],
  [
    "unsupported handover",
    "The seller will send the renewal paperwork.",
    ["I will send the initial paperwork."],
    false,
  ],
  [
    "conjunct with no evidence",
    "The seller will send the invoice and the contract.",
    ["I will send the invoice."],
    false,
  ],
  ["unverified manager", mgr, empty, false],
  ["explicit manager", mgr, ["Our manager will send the contract today."], true],
  ["wrong actor", mgr, ["I will send the contract today."], false],
  ["wrong managerial role", mgr, ["The director will send the contract today."], false],
  ["manager is recipient", mgr, ["I will send the contract to the manager today."], false],
  ["wrong object", mgr, ["The manager will send the invoice today."], false],
  ["wrong action", mgr, ["The manager will review the contract today."], false],
  ["only checking", mgr, ["The manager will check if we can send the contract today."], false],
  ["only planning", mgr, ["The manager plans to send the contract today."], false],
  ["tentative", mgr, ["The manager might send the contract today."], false],
  ["conditional", mgr, ["If the buyer signs, the manager will send the contract today."], false],
  [
    "retained condition",
    "The manager will send the contract today if legal approves.",
    ["The manager will send the contract today if legal approves."],
    true,
  ],
  [
    "invented condition",
    "The manager will send the contract today if finance approves.",
    ["The manager will send the contract today if legal approves."],
    false,
  ],
  [
    "condition moved",
    "If legal approves, the manager will send the contract today.",
    ["The manager will send the contract today if legal approves."],
    true,
  ],
  ["denial", mgr, ["The manager won't send the contract today."], false],
  ["not a question", mgr, ["The manager will send the contract today?"], false],
  [
    "quoted report stays attributed",
    "The buyer said the manager would send the contract today.",
    ["Can you confirm?", "Our manager will send the contract today."],
    true,
  ],
  [
    "wrong reporter",
    "The seller said the manager would send the contract today.",
    ["Can you confirm?", "Our manager will send the contract today."],
    false,
  ],
  ["first person contraction", seller, ["I'll email the contract on Friday."], true],
  ["future to completed", "The seller emailed the contract on Friday.", [mail], false],
  ["completed to future", seller, ["I emailed the contract on Friday."], false],
  [
    "completed",
    "The seller emailed the contract on Friday.",
    ["I emailed the contract on Friday."],
    true,
  ],
  [
    "completed request",
    "The seller signed the agreement.",
    ["Have I signed the agreement?"],
    false,
  ],
  ["buyer not seller", seller, ["Fine.", mail], false],
  ["buyer side", "The buyer will email the contract on Friday.", ["Fine.", mail], true],
  ["unrelated day", seller, ["I will email the contract.", "Friday is good for the call."], false],
  ["unrelated same turn", seller, ["I will email the contract. Friday is for a call."], false],
  [
    "time borrowed within sentence",
    seller,
    ["I will email the contract and call on Friday."],
    false,
  ],
  [
    "later correction",
    seller,
    [mail, "Okay.", "Correction, I will email the contract on Monday instead."],
    false,
    [0],
  ],
  [
    "unrelated correction",
    seller,
    [mail, "Okay.", "Correction, the demo will be on Monday."],
    true,
    [0],
  ],
  ["withdrawn", seller, [mail, "Please don't email me the contract."], false, [0]],
  ["uncited", seller, ["No plan yet.", "Okay.", mail], false, [0, 1]],
  ["channel absent", seller, ["I will send the contract on Friday."], false],
  ["channel swapped", seller, ["I will text the contract on Friday."], false],
  [
    "portal",
    "The seller will send the contract through the portal on Friday.",
    ["I will send the contract through the portal on Friday."],
    true,
  ],
  [
    "time mismatch",
    "The seller will email the contract on Friday at 9 am.",
    ["I'll email the contract on Friday at 9 pm."],
    false,
  ],
  [
    "deadline vs exact",
    "The seller will send the invoice at 10:30.",
    ["I will send the invoice by 10:30."],
    false,
  ],
  [
    "more specific object",
    "The manager will send the signed contract today.",
    ["The manager will send the contract today."],
    false,
  ],
  [
    "secondary claim",
    "I can check whether the policy applies, and the manager will send the contract today.",
    empty,
    false,
  ],
  [
    "mixed actions",
    "The seller will email the contract and refund the deposit.",
    ["I will email the contract."],
    false,
  ],
  [
    "both actions",
    "The seller will email the contract and refund the deposit.",
    ["I will email the contract and refund the deposit."],
    true,
  ],
  ["statement without actor", "The contract will be sent today.", empty, false],
  [
    "passive with actor",
    "The contract will be sent by the manager today.",
    ["The manager will send the contract today."],
    true,
  ],
  [
    "committed",
    "The seller promised to submit the application.",
    ["I will submit the application."],
    true,
  ],
  [
    "screening only",
    "The seller will submit the application.",
    ["I will review the application."],
    false,
  ],
  [
    "order",
    "The buyer will sign the order form tomorrow.",
    ["Great.", "I'll sign the order form tomorrow."],
    true,
  ],
  ["invoice", "The seller will send an invoice.", ["I will send a contract."], false],
  ["trial", "The seller will activate the trial.", ["I will extend the trial."], false],
  ["trial activation", "The seller will activate the trial.", ["I will activate the trial."], true],
  ["unsupported refund", "The seller will refund the deposit.", empty, false],
  ["promised discount", "The seller will apply the discount.", empty, false],
  ["service", "The seller will install the software on Tuesday.", empty, false],
  [
    "delivery",
    "The seller will ship the equipment today.",
    ["I'll ship the equipment today."],
    true,
  ],
  ["unsupported cancellation", "The buyer will cancel the subscription.", empty, false],
  ["renewal", "The seller will renew the subscription.", ["We will renew the subscription."], true],
  [
    "object pairing",
    "The seller will email the contract.",
    ["I will review the contract and email the invoice."],
    false,
  ],
  [
    "wrong quote actor",
    "The manager will email the quote today.",
    ["The seller will email the quote today."],
    false,
  ],
  ["first person exercise", "I'll send the contract today.", empty, false],
  ["practice question", "Which contract should I review?", empty, true],
  ["buyer request", "Can you send me the contract?", empty, true],
  ["no promise", "The manager has not promised to send a contract.", empty, true],
];
for (const [title, claim, lines, expected, ids] of cases) {
  test(title, () => {
    const source = lines.map((text, turn_id) => ({
      text,
      turn_id,
      speaker: turn_id % 2 === 0 ? "rep" : "customer",
      start_s: null,
      end_s: null,
    }));
    const anchors = ids ?? source.map((t) => t.turn_id);
    const results = [
      supportedTerms(claim, anchors, source),
      supportedPractice(source, anchors, [claim]),
      !!checkedClause(claim, anchors, source),
    ];
    assert.deepEqual(results, [expected, expected, expected]);
  });
}
const { jointCoach, jointCoachRevision } = await moduleFor("joint-coach");
const { currentPacket } = await moduleFor("terra-route");
const callback = "The seller will call the buyer on Tuesday.";
for (const [name, evidence, detail, question, keepDetail, keepScript] of [
  [
    "withholds a fabricated contract promise only",
    "Let me check who handles that.",
    mgr,
    "What would you like to verify?",
    false,
    true,
  ],
  [
    "keeps a documented handoff",
    "Our manager will send the contract today.",
    mgr,
    "What would you like to verify?",
    true,
    true,
  ],
  [
    "keeps the callback while suppressing a script that changes the actor",
    mail,
    seller,
    "Our manager will email the contract on Friday. Is that enough?",
    true,
    false,
  ],
  [
    "rejects dropped conditions without losing the confirmed callback",
    "Once finance signs, the manager will send the contract today.",
    mgr,
    "The manager will send the contract today. Does that help?",
    false,
    false,
  ],
]) {
  test("joint and saved read / " + name, async () => {
    const source = [task, evidence, "I'll call you on Tuesday.", "Tuesday works for me."].map(
      (text, turn_id) => ({
        turn_id,
        speaker: ["customer", "rep", "rep", "customer"][turn_id],
        text,
        start_s: null,
        end_s: null,
      }),
    );
    const answer = {
      need: "The buyer asked for next steps.",
      coaching: "Explain the remaining step.",
      action: callback,
      actionIds: [2, 3],
      detail,
      detailIds: [0, 1],
      proof: [0, 1],
      verified: [],
      scenario: "What is the next step?",
      question,
      when: "If they ask about timing",
      follow: "What date are you working toward?",
    };
    let requests = 0;
    const result = await jointCoach(
      source,
      "Business services",
      { anchors: [0, 1], final: [2, 3], candidates: "" },
      async () => {
        requests++;
        return { model: "fixture", toolResult: answer };
      },
    );
    assert.equal(requests, 1);
    assert.equal(result.finding.next, keepDetail ? callback + " " + detail : callback);
    assert.equal(result.card.next, result.finding.next);
    assert.equal(result.card.question, keepScript ? question : "");
    const saved = currentPacket([{ complete: true, terra: result }], source, jointCoachRevision);
    assert.equal(saved.state, keepScript ? "available" : "withheld");
    assert.deepEqual(saved.practice?.finding ?? saved.finding, result.finding);
    assert.equal(result.ontology.outcome, "unknown");
    assert.deepEqual(result.observations, []);
  });
}
