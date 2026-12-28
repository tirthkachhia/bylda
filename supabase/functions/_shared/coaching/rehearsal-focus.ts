import type { Evidence } from "./behavior-intelligence.ts";
import { screenedField } from "./sales-context.ts";

// The goal of a second question depends on the problem the buyer actually
// raised. Route by buyer language only. The writer still has to check what
// was answered later. Never include new transcript text or private fields.
const routes = [
  {
    key: "missingDelivery",
    cue: /\b(?:never (?:got|received)|(?:didn't|did not|haven't|have not|can't|cannot) (?:get|receive|find|see|open|access)|hasn't (?:arrived|come through))\b/i,
    guide:
      "For missing meeting information preserve the event and the delivery failure in need. Resolve access before it is too late. If a fallback was proposed, practice asking permission for it, then clarify a real contingency. Don't make them troubleshoot a mailbox.",
  },
  {
    key: "serviceRecovery",
    cue: /\b(?:charg(?:ed|ing) (?:me|us)|another charge|overcharg\w*|unexplained|billing (?:error|issue)|fee (?:had |has )?(?:increased|gone up)|nobody (?:called|responded)|missed payroll)\b/i,
    guide:
      "In service recovery name the actual error and route it to the right person. If they cannot talk, prioritize the requested callback and what to do if it fails. Otherwise establish what would verify resolution. Never assume damage or promise resolution.",
  },
  {
    key: "comparison",
    cue: /\b(?:compare (?:to|with|against)|stack up|how (?:are you|is (?:it|this|that)) different|you don't know who|disconcerting|what sets you apart)\b/i,
    guide:
      "In a direct comparison, address any loss of confidence first. Be candid about unfamiliar providers. Use their use case and ask for a decision criterion, then a concrete test of that criterion. Don't assert competitor details or retell contract history.",
  },
  {
    key: "process",
    cue: /\b(?:appl(?:y|ies|ication)|eligib\w*|qualif\w*|notif\w*|tax credits?|mandat\w*|required to)\b/i,
    guide:
      "Distinguish applicability from process. For eligibility build on known coverage and ask about one missing condition. For an application or notification question state what you must check yourself, then ask about any steps already taken or guidance received. No policy conclusions.",
  },
  {
    key: "workflow",
    cue: /\b(?:integrat\w*|compatib\w*|work(?:s)? with|print(?:ing)? (?:our |the |my )?checks?|on a weekly basis|every (?:pay|week)|manually|sync\w*)\b/i,
    guide:
      "For compatibility, preserve the exact step they need to keep. Ask about a missing handoff or exception, then the concrete input, output or acceptance test a specialist can verify. Avoid implying a feature works or a breakdown already exists.",
  },
  {
    key: "defer",
    cue: /\b(?:can't afford|not ready|cannot afford|give (?:me |us )?a call back|(?:next|this|in the) (?:spring|summer|winter|fall|quarter|year)|better time|hold off|call (?:back|me) later)\b/i,
    guide:
      "Separate permission for a later conversation from a refusal. Keep any channel, timing and purpose already settled. For reminders, reference their own reason for waiting. Learn a specific trigger for the agreed contact and how to handle it if the trigger is missing. No discovery to restart a sale after a deferral.",
  },
  {
    key: "comparisonScope",
    cue: /\b(?:savings?|save (?:me |us )?money|how (?:much|do you charge)|ballpark|invoices?|costs?|fees?|quot(?:e|es)|pricing|price|cheaper|competitive)\b/i,
    guide:
      "Compare the same service scope and billing period. Preserve the buyer’s non-price requirement. Learn what must be included or how they can verify a comparison without asking for confidential amounts or repeating known fees.",
  },
  {
    key: "continuity",
    cue: /\b(?:keep (?:our |my |using )|current(?:ly)?|shopping|training|setting up|easy to|important to|have to be able|need to be able|same (?:way|service)|year.end|audit)\b/i,
    guide:
      "Find what has to keep working through a change. Use the actual task, tool or dependency they mention. Ask for one step or example, then test a specific requirement exposed by that example. Never assume a problem, a new system or a switch.",
  },
  {
    key: "identity",
    cue: /\b(?:who (?:are you|is this)|where (?:are you|you) calling from|(?:what|which) company|who (?:are you|is that) with)\b|^\s*(?:\[name\],? )?with \[name\]\?/i,
    guide:
      "When a buyer is clarifying who called, distinguish that question from an objection. Never attribute the seller's history or rationale to them. If they accept a discussion without disclosing a problem, rehearse making its purpose concrete in the buyer's own role.",
  },
] as const;

export function rehearsalFocus(
  source: Evidence[],
  visible: ReadonlySet<number>,
  anchors: number[],
) {
  const shared = new Set(anchors);
  const buyers = source.filter(
    (t) =>
      t.speaker === "customer" &&
      visible.has(t.turn_id) &&
      screenedField(t.text) &&
      !/^\[(?:omitted|contact exchange)\]$/i.test(t.text.trim()),
  );
  const deliveryContext = source.some(
    (t) =>
      visible.has(t.turn_id) &&
      t.speaker !== "unknown" &&
      screenedField(t.text) &&
      /\b(?:inbox|spam|attachment|junk|email|invite|invitation|sent|message|link|document)\b/i.test(
        t.text,
      ),
  );
  const matches = routes
    .flatMap((route) => {
      if (route.key === "missingDelivery" && !deliveryContext) return [];
      const hits = buyers
        .filter((t) => route.cue.test(t.text.replaceAll("’", "'")))
        .map((t) => t.turn_id);
      if (!hits.length) return [];
      const cited = hits.filter((id) => shared.has(id)).slice(-2);
      const ids = [...new Set([...cited, ...hits.slice(-1)])].slice(0, 3);
      return [{ ...route, ids, rank: cited.length ? 1 : 0 }];
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 3);
  if (!matches.length) return;
  return {
    turns: Object.fromEntries(matches.map((m) => [m.key, m.ids])),
    guidance: [
      "buyerCues are possible coaching moments, never established needs. Resolve against the actual replies and later turns. Rehearse the biggest unresolved request or missed opportunity, not automatically the booking. Stop rules override every hint.",
      ...matches.map((m) => m.guide),
      "Keep the same task, constraint and buyer role through both questions. Treat historical terms as evidence only.",
    ].join("\n"),
  };
}
