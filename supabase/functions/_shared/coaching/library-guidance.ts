import type { Evidence } from "./behavior-intelligence.ts";
import { libraryRevision, libraryEntries, librarySources } from "./sales-library-data.ts";
import { isBuyerRefusal } from "./refusal.ts";
import { safeNote, selectMethod, type SalesMethod } from "./sales-methods.ts";
import { screenedField } from "./sales-context.ts";

export type LibraryLesson = (typeof libraryEntries)[number];
const sources = new Set<string>(librarySources.map((s) => s.id));
export type LibraryMatch = { revision: string; entryId: string; sourceIds: string[] };

// Shared by rehearsal, local previews and the optional joint prompt.
// A later restriction takes precedence over a promising earlier cue.
export function restrictsGuidance(text: string) {
  // Conditional permission and buyer-owned follow-up do not authorize a seller action.
  if (
    /(?:^|[.!?,;]\s*|\b(?:please|you should|you must|you need to|let['’]s)\s+)wait (?:until|for|till)\b/i.test(
      text.trim(),
    ) ||
    /\b(?:(?:don['’]t|do not|no) follow[ -]?up|(?:i|we)(?:['’]ll| will) (?:reach out|contact you|get back to you|call you) (?:when|if|once)|not (?:currently )?(?:considering|evaluating|comparing|switching)|no plans? to (?:change|switch))\b/i.test(
      text,
    )
  )
    return true;
  return /\b(?:only (?:send|email|call|text)|(?:email|text|phone) only|just (?:send|email)|no (?:calls?|emails?)|rather not|not ready|(?:don['’]t|do not) (?:want|need|contact|send|call|email)|too busy|call (?:me )?later|stop|no thanks|not (?:right )?now|next quarter|later this year|in a few months|hold off|after the holidays|next year)\b/i.test(
    text,
  );
}

const candidates = new Map<string, LibraryLesson[]>();
for (const entry of libraryEntries) {
  if (entry.audience !== "rep") continue;
  for (const id of entry.methodIds) {
    const group = candidates.get(id) ?? [];
    if (entry.specificCue) group.unshift(entry);
    else group.push(entry);
    candidates.set(id, group);
  }
}

// Input is a single cited buyer turn. A sales profile, a rehearsal scenario
// and a rep weakness cannot supply the cue for a library entry.
export function matchLibrary(
  method: SalesMethod,
  buyer: string,
  entries: readonly LibraryLesson[] = candidates.get(method.id) ?? [],
) {
  if (
    !method.cue.test(buyer) ||
    !screenedField(buyer) ||
    isBuyerRefusal(buyer) ||
    restrictsGuidance(buyer) ||
    ["permission", "incumbent", "defer"].includes(method.id)
  )
    return null;
  for (const e of entries) {
    if (
      e.audience !== "rep" ||
      !e.methodIds.includes(method.id) ||
      !e.cue ||
      e.cue.global ||
      e.cue.sticky ||
      !e.cue.test(buyer) ||
      e.excludeCue?.global ||
      e.excludeCue?.sticky ||
      e.excludeCue?.test(buyer)
    )
      continue;
    if (
      !e.sourceIds.length ||
      new Set(e.sourceIds).size !== e.sourceIds.length ||
      !e.sourceIds.every((id) => sources.has(id))
    )
      continue;
    const hint = e.promptHint && safeNote(e.promptHint);
    if (!hint || hint.length > 260 || /[\r\n]/.test(hint) || /\b(?:https?|www)\b/i.test(hint))
      continue;
    return {
      hint,
      receipt: { revision: libraryRevision, entryId: e.id, sourceIds: [...e.sourceIds] },
    };
  }
  return null;
}

// A native evidence anchor nominates a cue. Its reviewed buyer text, follow-on
// exchange and permission determine whether it can inform the existing request.
export function jointLibraryHint(
  source: readonly Evidence[],
  anchors: readonly number[],
  visible: ReadonlySet<number>,
) {
  if (
    !visible.has(source.length - 1) ||
    source.some(
      (turn) =>
        turn.speaker === "customer" &&
        (restrictsGuidance(turn.text) || isBuyerRefusal(turn.text)) &&
        !/^no(?:pe)?[.! ]*$/i.test(turn.text.trim()),
    )
  ) {
    return null;
  }
  for (const id of anchors) {
    const buyer = source[id];
    const reply = source[id + 1];
    if (
      !visible.has(id) ||
      !visible.has(id + 1) ||
      buyer?.speaker !== "customer" ||
      reply?.speaker !== "rep" ||
      buyer.turn_id !== id ||
      reply.turn_id !== id + 1 ||
      !screenedField(reply.text)
    ) {
      continue;
    }
    const method = selectMethod(buyer.text);
    const lesson = method && matchLibrary(method, buyer.text);
    if (lesson) return { turn: id, move: lesson.hint };
  }
  return null;
}
