export const scriptFeedbackReasons = {
  wrong_context: "Missed the buyer’s situation",
  unsupported_claim: "Included an unsupported claim",
  too_generic: "Too generic to use",
  awkward_to_say: "Awkward to say",
  other: "Something else",
} as const;

export type ScriptFeedbackReason = keyof typeof scriptFeedbackReasons;

export function isScriptFeedbackReason(value: unknown): value is ScriptFeedbackReason {
  return typeof value === "string" && Object.hasOwn(scriptFeedbackReasons, value);
}

export function isScriptRating(useful: unknown, reason: unknown) {
  return (
    typeof useful === "boolean" &&
    (reason === undefined || reason === null || (!useful && isScriptFeedbackReason(reason)))
  );
}
