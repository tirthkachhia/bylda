// Coaching prompts are suggestions, kept separate from transcript evidence.
export const reportGuidance = {
  discovery: {
    benefit:
      "An open question gives the buyer room to explain what a useful solution would change for them.",
    priority: "Find the buyer’s priority before recommending a solution",
    missed: "The rep did not ask a question to explore the buyer’s needs",
    why: "A pitch can cover the right features and still miss the buyer’s reason for considering a change.",
    action:
      "Ask one open question. Use the buyer’s answer to decide which benefit to explain first.",
    line: "What would you most like to change about how things work today?",
    repeat: "Which words from the question would you reuse with another buyer?",
    win: "The rep asked a question about the buyer’s needs",
    question: "Which detail in the buyer’s answer would change what you recommend?",
    check:
      "On the next 5 opportunities to recommend a solution, count how often you asked about the buyer’s needs first.",
  },
  clarification: {
    benefit: "Checking the concern helps the rep decide which part of the offer to explain.",
    priority: "Clarify the concern before answering",
    missed: "The rep responded to a concern without asking what was behind it",
    why: "The same objection can have several causes. A quick answer may miss the concern the buyer actually wants resolved.",
    action:
      "Pause after the objection. Ask one short question and use the buyer’s answer to narrow your response.",
    line: "Which part of that concerns you most?",
    repeat:
      "Listen for the question that invited the buyer to explain the objection. Try it with a different concern.",
    win: "The rep asked about the concern before responding",
    question: "What were you assuming about the objection, and what did the buyer actually say?",
    check:
      "For the next 5 objections, count how often a clarifying question came before your answer.",
  },
  listening: {
    benefit:
      "Reflecting a specific point gives the buyer a chance to confirm or correct the rep’s understanding.",
    priority: "Check that you heard the buyer correctly",
    missed: "The rep continued without reflecting the buyer’s point and checking it with them",
    why: "A quick acknowledgment can leave a misunderstanding in place. A short recap gives the buyer a chance to correct it.",
    action:
      "Restate the buyer’s main constraint in your own words, then pause for confirmation or a correction.",
    line: "It sounds like the main issue is [buyer’s concern]. Did I get that right?",
    repeat:
      "Compare the buyer’s words with the rep’s response. Identify the detail the rep picked up on.",
    win: "The rep acknowledged the buyer’s point and followed up on it",
    question: "Which part of the buyer’s message would you repeat back before moving on?",
    check:
      "For the next 5 needs or concerns the buyer shares, count how often you summarized the point and checked it.",
  },
  "next-step": {
    benefit:
      "Explicit agreement gives both sides a shared expectation for what happens after the call.",
    priority: "Make the follow-up explicit",
    missed: "The exchange ended without a clear agreement on the next action",
    why: "If the action or owner is unclear, each side may be waiting for the other to move first.",
    action:
      "If the buyer wants to continue, name the action, owner and timing. Wait for the buyer to agree or suggest a change.",
    line: "I can [agreed action] by [time]. Would that work for you?",
    repeat:
      "Listen for the proposed action and the buyer’s explicit agreement. Practice that handoff.",
    win: "The rep confirmed a specific next step with the buyer",
    question: "What did each person agree to do, and where did the buyer confirm it?",
    check:
      "Across the next 5 proposed follow-ups, count how often both sides agreed on a specific next action.",
  },
};
export type ReportBehavior = keyof typeof reportGuidance;
export function guideFor(key?: string) {
  return key && Object.hasOwn(reportGuidance, key)
    ? reportGuidance[key as ReportBehavior]
    : undefined;
}
