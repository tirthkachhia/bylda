import type { Evidence } from "./behavior-intelligence.ts";
import type { CanonicalKey } from "./canonical-behaviors.ts";
import { isBuyerRefusal } from "./refusal.ts";

type Exchange = { script?: unknown; context: Evidence[]; buyer: Evidence[]; rep: Evidence[] };

// Use identical ordering for the citation, private rehearsal and call review.
// Keep later turns for inspection, never as advance knowledge for the rep.
export function practiceExchange(evidence: Exchange) {
  if (!evidence || ![evidence.context, evidence.rep, evidence.buyer].every(Array.isArray))
    return null;
  const unique = new Map<number, Evidence>();
  for (const t of [...evidence.context, ...evidence.rep, ...evidence.buyer]) {
    if (!t || !Number.isSafeInteger(t.turn_id) || t.turn_id < 0 || typeof t.text !== "string")
      return null;
    const prior = unique.get(t.turn_id);
    if (prior && (prior.text !== t.text || prior.speaker !== t.speaker)) return null;
    unique.set(t.turn_id, t);
  }
  if (
    evidence.rep.some((t) => t.speaker !== "rep") ||
    evidence.buyer.some((t) => t.speaker !== "customer")
  )
    return null;
  const ordered = [...unique.values()].sort((a, b) => a.turn_id - b.turn_id);
  const customers = ordered.filter((t) => t.speaker === "customer" && t.text.trim());
  const response = ordered.find(
    (t) => t.text.trim() && evidence.rep.some((r) => r.turn_id === t.turn_id),
  );
  const refusal = customers.find((t) => isBuyerRefusal(t.text));
  const prompt = customers.filter((t) => response && t.turn_id < response.turn_id).at(-1);
  const after = customers.find((t) => response && t.turn_id > response.turn_id);
  return { ordered, response, refusal, prompt, after, script: evidence.script };
}

type Topic = {
  match: RegExp;
  label: string;
  discovery: string;
  clarification: string;
  listening: string;
  follow: string;
};

// Curated speech only. Never interpolate transcript text, a quoted price,
// contact details or unapproved claims into a script.
const topics: Topic[] = [
  {
    match: /\b(?:data security|privacy|secure|personal data|confidential|compliance)\b/,
    label: "data protection",
    discovery: "What would your team need to verify about how data is handled?",
    clarification: "Which part of how the data is handled concerns you?",
    listening: "You want to understand how the data is protected. Is that right?",
    follow: "What evidence would help you check that requirement?",
  },
  {
    match: /\b(?:costs?|pricing|price|fees?|budget|expensive|afford|cheaper|premium|how much)\b/,
    label: "cost",
    discovery: "How are you evaluating whether the cost makes sense?",
    clarification: "Which part of the cost concerns you most?",
    listening: "It sounds like cost is on your mind. Am I hearing that right?",
    follow: "What would you compare that cost against?",
  },
  {
    match:
      /\b(?:switch(?:ing)?|setup|set up|onboarding|rollout|migration|migrat\w*|implementation|disrupt\w*|moving .{0,35} over)\b/,
    label: "switching systems",
    discovery: "What needs to keep working during the change?",
    clarification: "Which part of the change feels riskiest?",
    listening: "It sounds like the transition matters here. Is that right?",
    follow: "How would that affect the team’s day-to-day work?",
  },
  {
    match:
      /\b(?:approval|sign off|sign-off|decision maker|speak to (?:the|my) team|check with|ask (?:my|our) (?:manager|boss|partner))\b/,
    label: "the decision process",
    discovery: "How does your team usually make a decision like this?",
    clarification: "What needs to be clear before you discuss this with them?",
    listening: "It sounds like someone else needs a say. Did I get that right?",
    follow: "What questions do you expect them to ask?",
  },
  {
    match:
      /\b(?:current (?:vendor|provider|supplier)|already (?:have|use|work with)|under contract)\b/,
    label: "the current arrangement",
    discovery: "What works well about your current arrangement?",
    clarification: "What would make a change worth considering, if anything?",
    listening: "You already have something in place. Is that right?",
    follow: "What would you want to keep exactly as it is?",
  },
  {
    match: /\b(?:dispatch\w*|schedul\w* (?:service|jobs|technicians)|technicians?)\b/,
    label: "dispatch",
    discovery: "How do you decide who takes each job today?",
    clarification: "Where does assigning a job get complicated?",
    listening: "It sounds like coordinating jobs takes work. Have I got that right?",
    follow: "What happens when a job changes at short notice?",
  },
  {
    match: /\b(?:coverage|insurance|policy)\b/,
    label: "coverage",
    discovery: "What would you want the coverage to take care of first?",
    clarification: "Which part of the coverage would you like to go over?",
    listening: "You want to be clear on what’s covered. Is that right?",
    follow: "What situation would you like to check?",
  },
  {
    match: /\b(?:timing|timeline|deadline|too soon|too late|next quarter|next year)\b/,
    label: "timing",
    discovery: "What’s driving the timing on your side?",
    clarification: "Which part of the timeline is difficult?",
    listening: "It sounds like timing matters here. Is that right?",
    follow: "What needs to happen first?",
  },
];

function topicFor(text: string) {
  // Prefer a specific correction over the topic it replaces. Avoid picking
  // one constraint when the buyer mentions several in the same breath.
  const parts = text
    .split(/\b(?:but|instead|actually|rather|it['’]s about)\b|[.;!?]/)
    .filter((s) => s.trim());
  for (const part of parts.reverse()) {
    const hits = topics.filter((t) => t.match.test(part));
    if (!hits.length) continue;
    if (
      hits.length !== 1 ||
      /\b(?:not (?:about |the |a )?|isn't |is not |no (?:issue|problem|concern) with |fine with |happy with |not worried about )/.test(
        part,
      )
    )
      return;
    return hits[0];
  }
}

export type PracticeScript = {
  cue: Evidence;
  line: string;
  branch?: { when: string; line: string };
  stop: boolean;
  check?: string;
};
export function practiceScript(
  key: CanonicalKey | "premature",
  exchange: ReturnType<typeof practiceExchange>,
): PracticeScript | null {
  if (!exchange?.response || key === "premature") return null;
  const { refusal, prompt } = exchange;
  if (refusal)
    return {
      cue: refusal,
      line: "Understood. I’ll leave it there. Thank you for your time.",
      stop: true,
    };
  if (!prompt) return null;
  const text = prompt.text.toLowerCase().replaceAll("’", "'");
  if (
    /\b(?:(?:in|at|to) (?:the )?hospital|grieving|passed away|family emergency|bereavement)\b/.test(
      text,
    )
  )
    return {
      cue: prompt,
      line: "I’m sorry you’re dealing with that. Let’s stop here.",
      stop: true,
    };
  if (
    /\b(?:(?:i'm|i am|we're|we are|too) busy|^busy|got to go|have to go|need to go|no time|bad time|can'?t talk|cannot talk|not (?:a good time|the right time|now))\b/.test(
      text,
    )
  )
    return { cue: prompt, line: "Of course. I’ll let you go. Thanks for your time.", stop: true };
  // Resolve a request to verify or read documents before any sales drill.
  if (
    /\b(?:scam|fraud|legitimate|legit|verify (?:you|your identity|who you are)|know (?:you|this) (?:are|is) real)\b/.test(
      text,
    )
  )
    return {
      cue: prompt,
      stop: false,
      check: "Did the rep pause and leave verification in the buyer’s hands?",
      line: "Let’s pause. Please verify who you’re speaking with through a source you trust before sharing anything.",
      branch: {
        when: "If they ask how",
        line: "You can contact the company directly using a number you find independently.",
      },
    };
  if (
    /\b(?:see|read|review|look (?:over|at)|view) (?:a |the |my |this )?(?:application|form|contract|agreement|paperwork)\b/.test(
      text,
    )
  )
    return {
      cue: prompt,
      stop: false,
      check: "Did the buyer have time to read and ask questions before deciding?",
      line: "Of course. Let’s pause so you can review it before deciding.",
      branch: { when: "After they’ve read it", line: "What would you like to go over together?" },
    };
  if (
    /\b(?:just (?:want|need) (?:some |the )?(?:information|details|info)|only (?:looking|researching)|not ready to (?:buy|start|sign|decide))\b/.test(
      text,
    )
  )
    return {
      cue: prompt,
      stop: false,
      check: "Did the rep answer the question without asking for a commitment?",
      line: "We can keep this to information. What would you like to understand first?",
      branch: { when: "Once you’ve answered", line: "Have I covered what you wanted to know?" },
    };
  if (
    /\b(?:can(?:not|'t) afford|too expensive|over (?:my|our) budget|out of (?:my|our) (?:budget|price range))\b/.test(
      text,
    )
  )
    return {
      cue: prompt,
      stop: false,
      check: "Did the rep ask permission before exploring alternatives?",
      line: "It sounds like that’s more than you’re comfortable spending. Would you prefer to stop here?",
      branch: {
        when: "Only if they want alternatives",
        line: "What range, if any, would feel manageable?",
      },
    };
  if (
    key === "listening" &&
    /\b(?:calls?|calling|phones?|contact(?:s|ing)?)\b.{0,48}\b(?:separately|one (?:at a time|by one)|individually)\b/.test(
      text,
    ) &&
    !/\b(?:no|not|don't|doesn't|never)\b/.test(text)
  )
    return {
      cue: prompt,
      stop: false,
      line: "So you’re reaching out to people one at a time. Is that right?",
      branch: { when: "If they confirm", line: "How long does that usually take?" },
    };
  if (
    /\b(?:how much (?:is|are|does|would|will)|what(?: is| are|'s) (?:the|your) (?:price|cost|fee))\b/.test(
      text,
    )
  )
    return {
      cue: prompt,
      stop: false,
      check: "Did the rep give a verified price or explain what still needed checking?",
      line: "Let me check the exact cost so I can give you an accurate answer.",
      branch: {
        when: "After sharing the verified price",
        line: "Would a breakdown of what’s included help?",
      },
    };
  const topic = topicFor(text);
  if (
    key === "clarification" &&
    /\b(?:justify|business case)\b/.test(text) &&
    topic?.label === "cost"
  )
    return {
      cue: prompt,
      stop: false,
      line: "What result would make the cost worthwhile?",
      branch: { when: "If they name a result", line: "How would you measure that today?" },
    };
  if (key === "next-step")
    return {
      cue: prompt,
      stop: false,
      line: topic
        ? "Would it help to review " + topic.label + " together?"
        : "Would you like to take this any further?",
      branch: {
        when: "If they want to continue",
        line: "Who should take the next step, and when would work for you?",
      },
    };
  if (!topic)
    return {
      cue: prompt,
      stop: false,
      line: {
        discovery: "What would you most like to change about how things work today?",
        clarification: "Which part would you like me to explain first?",
        listening: "I want to make sure I’ve understood. What would you most like me to take away?",
      }[key],
      branch: {
        when: "If they share a priority",
        line: "What would a good result look like for you?",
      },
    };
  return {
    cue: prompt,
    stop: false,
    line: topic[key],
    branch: {
      when: key === "listening" ? "If they confirm" : "If they want to explore it",
      line: topic.follow,
    },
  };
}
