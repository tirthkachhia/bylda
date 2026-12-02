type Definition = { id: string; label: string; behavior_key: string; minimum_events: number };
type Representative = { id: string; name: string };
export function askActionKind(question: string) {
  const q = question.trim().toLowerCase();
  if (
    !/^(?:(?:please|can you|could you|would you)\s+)?(?:create|assign|plan|add|set)\b/.test(q) ||
    /\b(?:don't|do not|never|avoid|not)\b|[0-9%]/.test(q)
  )
    return null;
  return /\bmonitor\b/.test(q) ? "monitor" : /\bobjective\b/.test(q) ? "assign-objective" : null;
}
/** Only an explicit, unambiguous user request can create a review draft. Never execute here. */
export function proposedAskAction(
  question: string,
  definitions: Definition[],
  representatives: Representative[],
  personalRep?: string,
) {
  const q = question.toLowerCase();
  const kind = askActionKind(question);
  if (!kind) return null;
  const matches = definitions.filter(
    (d) => q.includes(d.label.toLowerCase()) || q.includes(d.behavior_key.replaceAll("-", " ")),
  );
  if (matches.length !== 1) return null;
  const named = representatives.filter((r) => q.includes(r.name.toLowerCase()));
  if (
    personalRep &&
    (named.some((r) => r.id !== personalRep) || (/\bto\b/.test(q) && !named.length))
  )
    return null;
  let ids = personalRep ? [personalRep] : named.map((r) => r.id);
  ids = [...new Set(ids)];
  if (!ids.length || ids.length > 100) return null;
  return {
    kind,
    input: {
      definitionId: matches[0].id,
      participantIds: ids,
      targetEligible: Math.max(20, matches[0].minimum_events),
    },
  };
}
