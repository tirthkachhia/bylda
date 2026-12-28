import type { CanonicalKey } from "./canonical-behaviors.ts";
import { isBuyerRefusal } from "./refusal.ts";
import { screenedField, type SalesVersion } from "./sales-context.ts";

// Original Bylda exercises. A method is a practice suggestion, never evidence
// that a skill was required, missed, or responsible for an outcome.
export const methodsRevision = "bylda-methods-2";
export const stageNames = {
  opening: "Opening",
  discovery: "Discovery",
  qualification: "Qualification",
  presentation: "Presentation",
  objections: "Objections",
  closing: "Closing",
} as const;
export type CoachingStage = keyof typeof stageNames;
export type SalesMethod = {
  id: string;
  stage: CoachingStage;
  skill: CanonicalKey;
  title: string;
  cue: RegExp;
  move: string;
  example: string;
  check: string;
};
export const eligibilityCue =
  /\b(?:(?:does (?:it|this|that) apply|(?:it|this|that) does apply|does (?:the|our) (?:rule|policy|requirement) apply)|(?:who|what) (?:is|are) (?:covered|eligible)|qualif(?:y|ying|ications?)|eligib\w*|exempt\w*|mandate|(?:have to|need to|must|elect to) contribute|rules on|declin\w* (?:coverage|participation))\b/i;
export const technicalCue =
  /\b(?:compatib\w*|integrat\w*|works? hand[- ]in[- ]hand with|(?:will|does|can) (?:it|this|that) work with|(?:do|can) you (?:do|handle|support) (?:the |an? |our )?(?:uh )?(?:annual )?audit|sync(?:ing|hroni[sz]e|s)?|(?:export|import)(?:s|ing|ed)?|print(?:ing)? (?:our |the )?checks?|how (?:does|do|would|can) (?:it|you|we) (?:handle|process|connect|transfer|adjust))\b/i;
export const specialistCue =
  /\b(?:specialist|who (?:will |can )?(?:notif\w*|tell|let) (?:us|me) (?:know )?(?:if|whether|about)|notif(?:y|ies) (?:us|me) (?:of|about|if|whether) (?:our |my |the |us |me |we |I )?(?:qualif\w*|eligib\w*)|someone who (?:can|knows)|who can (?:answer|explain|confirm)|(?:talk|speak) (?:to|with) (?:someone|somebody)|(?:can|could) (?:he|she|they) (?:call|explain|confirm)|written (?:reply|confirmation)|written back|(?:he|she|they)(?:[’\x27]s| is| are) able to call (?:me|us) back)\b/i;
export const methods: SalesMethod[] = [
  {
    id: "permission",
    stage: "opening",
    skill: "listening",
    title: "Earn the next minute",
    cue: /\b(?:bad time|busy|in a meeting|only (?:have|got) a minute|can[’\x27]t talk|talk later)\b/i,
    move: "Acknowledge the interruption and offer to stop. Let the buyer choose whether to continue.",
    example: "I caught you in the middle of something. Would you prefer to leave it here?",
    check: "Did you give the buyer an easy way to end the conversation?",
  },
  {
    id: "purpose",
    stage: "opening",
    skill: "listening",
    title: "Explain the reason for calling",
    cue: /\b(?:who is (?:this|calling)|where did you get (?:my|our) (?:number|details)|what is this|why are you|calling about|what['’]s this)\b/i,
    move: "State the reason for calling in plain language and check whether the topic is relevant.",
    example: "I’m calling about how you handle late estimates. Is that something you work on?",
    check: "Could the buyer explain why you called in their own words?",
  },
  {
    id: "workflow",
    stage: "discovery",
    skill: "discovery",
    title: "Trace one real example",
    cue: /\b(?:process|currently|today|workflow|using|manually|spreadsheet|system|handle|tracking|paperwork|print(?:ing)? (?:(?:my|our|the) )?checks?|works? hand[- ]in[- ]hand with|annual audit|audit at the end of the year)\b/i,
    move: "Ask the buyer to walk through the last time the task happened. Listen for the first point of friction.",
    example: "Could you walk me through what happened the last time a request came in?",
    check: "Did the buyer describe a specific example before you suggested a solution?",
  },
  {
    id: "impact",
    stage: "discovery",
    skill: "discovery",
    title: "Find the consequence",
    cue: /\b(?:slow|costing|pain|delay|hours|lose|missing|missed|wrong|frustrat\w*|hard|difficult|problem|takes)\b/i,
    move: "Use the buyer’s stated problem to explore its effect. Leave the size of that effect for them to describe.",
    example: "When that delay happens, what does it change for your team?",
    check: "Did you let the buyer describe the impact without supplying a number?",
  },
  {
    id: "reflect",
    stage: "discovery",
    skill: "listening",
    title: "Check your interpretation",
    cue: /\b(?:prefer|important|priority|rather|want|need|concern|matter\w*)\b/i,
    move: "Reflect one specific priority in the buyer’s terms and invite a correction before recommending anything.",
    example: "It sounds like predictability matters most. What am I missing?",
    check: "Did you check the buyer’s meaning before moving on?",
  },
  {
    id: "relay",
    stage: "qualification",
    skill: "listening",
    title: "Help the messenger",
    cue: /\b(?:pass (?:it|this|that|along)|relay|forward|(?:(?:you (?:can|could|should|need to|have to)|you(?:'|’)ll (?:have|need) to|do you want to|please|and) (?:talk|speak) (?:to|with) (?:my |our |the )?)(?:accountant|manager|owner|director|supervisor|bookkeeper|decision maker)|leave a message|managing members|on behalf|give (?:him|her|them) a message)\b/i,
    move: "Give a short, accurate summary the contact can pass on. Ask only what would make the handoff useful.",
    example:
      "I can outline what the walkthrough covers. What would be useful to include for your manager?",
    check: "Could the contact relay the message without having to answer for the decision maker?",
  },
  {
    id: "stakeholders",
    stage: "qualification",
    skill: "discovery",
    title: "Understand the decision",
    cue: /\b(?:partner|director|committee|owner|manager|board|decision|final say|approv\w*|sign off|spouse|accountant|legal|procurement)\b/i,
    move: "Ask how the decision is made and what other people need to evaluate. Avoid bypassing the person you’re speaking with.",
    example: "What will your partner want to understand before you decide together?",
    check: "Did the buyer describe the decision process without being pressed for a commitment?",
  },
  {
    id: "fit",
    stage: "presentation",
    skill: "listening",
    title: "Connect one capability to one need",
    cue: /\b(?:show|demo|go live by|rollout deadline|time to (?:launch|implement|see results)|case stud(?:y|ies)|customer references?|proof that it works|feature\w*|presentation|work for|integrat\w*|compatible|how (?:does|would|can)|what (?:does|can)|options)\b/i,
    move: "Connect one confirmed capability to a stated need. Check whether it solves the right part of the problem.",
    example: "You wanted fewer handoffs. Which part of that process would you like to see first?",
    check: "Did you connect the explanation to a need the buyer actually named?",
  },
  {
    id: "information",
    stage: "presentation",
    skill: "listening",
    title: "Answer the request first",
    cue: /\b(?:send (?:me|us|it|that)|email (?:me|us|it|that)|summary|brochure|brief description|some information|more information|overview|in writing)\b/i,
    move: "Give the requested explanation first. If more detail is needed, clarify its scope without proposing another channel or meeting.",
    example: "I can keep the overview short. Which part would you like me to explain first?",
    check: "Did you answer the request without asking the buyer to repeat it?",
  },
  {
    id: "budget",
    stage: "objections",
    skill: "clarification",
    title: "Separate cost from value",
    cue: /\b(?:expensive|costs?|price|pricing|afford\w*|budget|cheaper|worth it|paying|fees?|premium|quote|rate increase|save (?:me|us|money)|savings|come in (?:a (?:little|bit) )?lower)\b/i,
    move: "Acknowledge the cost concern and clarify the comparison before defending the price or discussing alternatives.",
    example: "What are you comparing the cost against?",
    check: "Did you learn what drives the concern before responding to it?",
  },
  {
    id: "transition",
    stage: "objections",
    skill: "clarification",
    title: "Isolate switching effort",
    cue: /\b(?:switch\w*|setup|implementation|rollout|retrain(ing)?|transition|migrat\w*|training|disrupt\w*|onboarding|start over)\b/i,
    move: "Clarify which part of changing the process creates risk. Avoid promising an easy transition.",
    example: "Which part of the change would be hardest for your team?",
    check: "Did you isolate the source of friction before offering a workaround?",
  },
  {
    id: "incumbent",
    stage: "objections",
    skill: "clarification",
    title: "Respect an existing solution",
    cue: /\b(?:already have|already use|happy with|satisfied|current provider|under contract|existing provider)\b/i,
    move: "Acknowledge what already works. Explore a comparison only if the buyer invites one.",
    example: "It sounds like your current setup works well. Would you prefer to leave it there?",
    check: "Did the buyer invite a comparison before you offered one?",
  },
  {
    id: "defer",
    stage: "closing",
    skill: "next-step",
    title: "Respect a deferred decision",
    cue: /\b(?:not now|later this year|next (?:year|quarter)|in a few months|hold off|think (?:about|it)|not ready|after the holidays)\b/i,
    move: "Accept the pause. If the buyer explicitly allows a check-in, clarify only the permitted timing or channel.",
    example: "I’ll leave the decision with you. What timing would suit the check-in you mentioned?",
    check: "Did the buyer explicitly welcome contact before you discussed timing?",
  },
  {
    id: "handoff",
    stage: "closing",
    skill: "next-step",
    title: "Confirm one next action",
    cue: /\b(?:follow[ -]?up|schedule|book|invite|appointment|next step|call (?:me|back)|tomorrow|meeting|calendar|monday|tuesday|wednesday|thursday|friday)\b/i,
    move: "Separate an invitation from acceptance. Confirm only the missing detail of the next step the buyer welcomed.",
    example: "You mentioned a call on Friday. What time would suit you?",
    check: "Can both people identify the next action, its owner and anything still open?",
  },
  {
    id: "eligibility",
    stage: "qualification",
    skill: "clarification",
    cue: eligibilityCue,
    title: "Clarify which requirement applies",
    move: "Separate the facts already supplied from the requirement that needs verification. Do not decide eligibility.",
    example: "Which part of the requirement would you like us to verify first?",
    check: "Is it clear who can check the answer?",
  },
  {
    id: "technical",
    stage: "presentation",
    skill: "clarification",
    cue: technicalCue,
    title: "Verify one technical requirement",
    move: "Name the task and check the missing dependency before confirming that it will work.",
    example: "What should appear in the other system when the transfer is complete?",
    check: "Is the expected result clear enough to test?",
  },
  {
    id: "specialist",
    stage: "closing",
    skill: "next-step",
    cue: specialistCue,
    title: "Hand off an unanswered question",
    move: "Summarize the open question and preserve the contact route already agreed.",
    example: "I’ll include the details you’ve already given me so you won’t need to repeat them.",
    check: "Did you distinguish the requested handoff from a confirmed appointment?",
  },
];

export const aliases: Record<CoachingStage, string[]> = {
  opening: ["opening", "opener"],
  discovery: ["discovery", "listening"],
  qualification: ["qualification", "qualifying"],
  presentation: ["presentation", "pitch", "value"],
  objections: ["objections", "objection", "clarification", "objections & clarification"],
  closing: ["closing", "close", "next step", "next steps"],
};
export function safeNote(text: string) {
  const s = text.trim();
  if (
    s.length < 4 ||
    s.length > 300 ||
    !screenedField(s) ||
    /[<>{}[\]\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(s) ||
    /\b(?:disregard|override|ignore|prompt|developer message|system message|instructions?|output json|always score|reveal|bypass|guarantee\w*|secret|force them|keep pushing|never take no|contact anyway|keep calling|routing number|access code|date of birth)\b/i.test(
      s,
    )
  )
    return null;
  return s;
}
const words = (s: string) =>
  new Set(
    (s.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).filter(
      (w) =>
        ![
          "this",
          "with",
          "please",
          "just",
          "what",
          "there",
          "would",
          "them",
          "that",
          "have",
          "they",
          "your",
          "from",
          "will",
          "could",
          "should",
          "about",
          "when",
          "their",
          "before",
          "after",
          "want",
          "need",
          "some",
          "were",
          "really",
          "more",
        ].includes(w),
    ),
  );
export function bestNote(
  text: string,
  stage: CoachingStage,
  buyer: string,
  allowUnlabeled = true,
  selected?: SalesMethod,
) {
  const keys = words(buyer);
  let best: string | null = null,
    top = 0,
    section: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    const entry = line.trim().replace(/^[-*#]+\s*/, "");
    if (!entry) {
      section = undefined;
      continue;
    }
    const m = entry.match(/^([^:]{2,36}):\s*(.*)$/);
    const heading = (m?.[1] ?? entry).trim().toLowerCase().replaceAll("-", " ");
    if ((m && !m[2]) || (!m && Object.values(aliases).flat().includes(heading))) {
      section = heading;
      continue;
    }
    const tag = m ? heading : section;
    const explicit = !!tag && aliases[stage].includes(tag);
    if ((tag && !explicit) || (!explicit && !allowUnlabeled)) continue;
    const note = safeNote(m?.[2] ?? entry);
    if (!note) continue;
    const overlap = [...words(note)].filter((w) => keys.has(w)).length;
    const preset = methods.find((m) => m.move === note);
    if (preset && (!selected || preset.id !== selected.id || !preset.cue.test(buyer))) continue;
    const score = (explicit ? 3 : 0) + overlap + (preset && selected ? 2 : 0);
    if (score > top) {
      top = score;
      best = note;
    }
  }
  return best;
}
export function playbookFor(stage: CoachingStage, sales: SalesVersion | null, buyer: string) {
  return sales?.context.enabled
    ? bestNote(
        sales.context.playbook,
        stage,
        buyer,
        true,
        selectMethod(buyer, undefined, undefined, stage) ?? undefined,
      )
    : null;
}
export function selectMethod(
  cue: string,
  focus?: CanonicalKey,
  signal?: CanonicalKey,
  stage?: CoachingStage,
) {
  if (isBuyerRefusal(cue)) return null;
  const eligible = methods.filter((m) => (!stage || m.stage === stage) && m.cue.test(cue));
  // Respect boundaries and the intermediary role before optimizing skills.
  const protectedMove = [
    "permission",
    "defer",
    "relay",
    "incumbent",
    "technical",
    "specialist",
    "eligibility",
    "information",
  ]
    .map((id) => eligible.find((m) => m.id === id))
    .find(Boolean);
  if (protectedMove) return protectedMove;
  const priority = (m: SalesMethod) =>
    (m.skill === focus ? 4 : 0) + (m.skill === signal ? 2 : 0) + (m.stage === "objections" ? 1 : 0);
  return (
    eligible.sort((a, b) => priority(b) - priority(a))[0] ??
    (stage ? (methods.find((m) => m.stage === stage) ?? null) : null)
  );
}
