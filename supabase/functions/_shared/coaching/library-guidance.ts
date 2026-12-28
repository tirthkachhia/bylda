import { libraryRevision, libraryEntries, librarySources } from "./sales-library-data.ts";
import { isBuyerRefusal } from "./refusal.ts";
import { safeNote, type SalesMethod } from "./sales-methods.ts";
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
