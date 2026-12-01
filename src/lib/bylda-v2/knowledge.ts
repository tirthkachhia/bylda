import type { KnowledgeObject } from "./types";
export function saveKnowledgeDraft(
  object: KnowledgeObject,
  draft: NonNullable<KnowledgeObject["draft"]>,
  expectedVersion: number,
): KnowledgeObject {
  if (object.version !== expectedVersion)
    throw new Error("The published version changed. Reload before saving this draft.");
  if (!draft.title.trim() || !draft.guidance.trim() || !draft.changeNote.trim())
    throw new Error("Include a title, guidance and change note.");
  return { ...object, draft: { ...draft, version: object.version + 1 } };
}
export function reviewKnowledgeDraft(
  object: KnowledgeObject,
  decision: "approve" | "changes" | "reject",
  expectedVersion: number,
): KnowledgeObject {
  if (object.version !== expectedVersion)
    throw new Error("The published version changed. Reload before reviewing.");
  if (!object.draft || object.draft.status !== "submitted")
    throw new Error("Only a submitted draft can be reviewed.");
  if (decision !== "approve")
    return {
      ...object,
      draft: { ...object.draft, status: decision === "changes" ? "changes-requested" : "rejected" },
    };
  return {
    ...object,
    version: object.draft.version,
    title: object.draft.title,
    guidance: object.draft.guidance,
    maturity: "reviewed",
    draft: undefined,
    history: [
      ...(object.history ?? []),
      { version: object.version, title: object.title, guidance: object.guidance },
    ],
  };
}
