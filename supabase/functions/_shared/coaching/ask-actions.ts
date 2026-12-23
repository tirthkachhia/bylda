type Definition = { id: string; label: string; behavior_key: string; minimum_events: number };
type Representative = { id: string; name: string };
const normalize = (value: string) =>
  value.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");

/** Resolve each complete name to exactly one authorized profile. Prefer a full
 * name to a shorter name contained in it, and require explicit list separators. */
function namedParticipants(question: string, representatives: Representative[]) {
  const target = question.match(/\b(?:objective|monitor) (?:to|for) (.+)$/u)?.[1];
  const text = target ?? question;
  const byName = new Map<string, Set<string>>();
  for (const rep of representatives) {
    const name = normalize(rep.name);
    if (!name) continue;
    if (!byName.has(name)) byName.set(name, new Set());
    byName.get(name)!.add(rep.id);
  }
  const matches: { start: number; end: number; ids: Set<string> }[] = [];
  for (const [name, ids] of byName) {
    for (
      let start = text.indexOf(name);
      start !== -1;
      start = text.indexOf(name, start + name.length)
    ) {
      const end = start + name.length;
      if (start && /[\p{L}\p{N}_'-]/u.test(text[start - 1])) continue;
      if (/[\p{L}\p{N}_'-]/u.test(text[end] ?? "")) continue;
      matches.push({ start, end, ids });
    }
  }
  matches.sort((a, b) => a.start - b.start || b.end - a.end);
  const result: string[] = [];
  let lastEnd = 0;
  for (const { start, end, ids } of matches) {
    if (end <= lastEnd) continue;
    if (ids.size !== 1 || start < lastEnd) return null;
    if (target && !lastEnd && start !== 0) return null;
    if (lastEnd && !/^(?:,|,?\s*and|&)$/u.test(text.slice(lastEnd, start).trim())) return null;
    result.push(...ids);
    lastEnd = end;
  }
  // Do not turn a partially resolved list into a proposal for just one person.
  if (target && lastEnd && !/^(?: please)?[.!?]?$/.test(text.slice(lastEnd))) return null;
  return result;
}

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
  const q = normalize(question);
  const kind = askActionKind(question);
  if (!kind) return null;
  const matches = definitions.filter(
    (d) => q.includes(d.label.toLowerCase()) || q.includes(d.behavior_key.replaceAll("-", " ")),
  );
  if (matches.length !== 1) return null;
  const named = namedParticipants(q, representatives);
  if (!named) return null;
  if (
    personalRep &&
    (named.some((id) => id !== personalRep) ||
      (/\b(?:to|for)\b/.test(q) && !named.length && !/\b(?:to|for) me[.!?]?$/.test(q)))
  )
    return null;
  let ids = personalRep ? [personalRep] : named;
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
