import type { Evidence } from "./behavior-intelligence.ts";
import { libraryRevision, libraryEntries, librarySources } from "./sales-library-data.ts";
import { isBuyerRefusal } from "./refusal.ts";
import { safeNote, selectMethod, type SalesMethod } from "./sales-methods.ts";
import { screenedField } from "./sales-context.ts";

export type LibraryLesson = (typeof libraryEntries)[number];
const sources = new Set<string>(librarySources.map((s) => s.id));
export type LibraryMatch = { revision: string; entryId: string; sourceIds: string[] };

// Input is a single cited buyer turn. A sales profile, a rehearsal scenario
// and a rep weakness cannot supply the cue for a library entry.
export function matchLibrary(
  method: SalesMethod,
  buyer: string,
  entries: readonly LibraryLesson[] = libraryEntries,
) {
  if (
    !method.cue.test(buyer) ||
    !screenedField(buyer) ||
    isBuyerRefusal(buyer) ||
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
      !e.cue.test(buyer)
    )
      continue;
    if (!e.sourceIds.length || !e.sourceIds.every((id) => sources.has(id))) continue;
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
        isBuyerRefusal(turn.text) &&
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
      reply?.speaker !== "rep"
    ) {
      continue;
    }
    const method = selectMethod(buyer.text);
    const lesson = method && matchLibrary(method, buyer.text);
    if (lesson) return { turn: id, move: lesson.hint };
  }
  return null;
}
