export type AskSource = {
  id: string;
  call_id: string;
  run_id: string;
  run_kind?: "behavior" | "canonical";
  turn_id: number;
  speaker: string;
  text: string;
  start_s: number | null;
};
export const askAnswerTool = {
  name: "answer_from_call_evidence",
  description: "Answer with source-linked statements or abstain.",
  parameters: {
    type: "object",
    properties: {
      segments: {
        type: "array",
        maxItems: 6,
        items: {
          type: "object",
          properties: {
            text: { type: "string" },
            source_ids: { type: "array", items: { type: "string" } },
          },
          required: ["text", "source_ids"],
        },
      },
    },
    required: ["segments"],
  },
};
export function normalizeAskAnswer(raw: unknown, sources: AskSource[]) {
  const segments = (raw as { segments?: unknown } | null)?.segments;
  if (!Array.isArray(segments) || !segments.length || segments.length > 6) return null;
  const lookup = new Map(sources.map((source) => [source.id, source]));
  const citations = new Map<string, AskSource>();
  const paragraphs: string[] = [];
  const claims: { claim_id: string; text: string; source_ids: string[] }[] = [];
  for (const segment of segments) {
    if (
      !segment ||
      typeof segment.text !== "string" ||
      !segment.text.trim() ||
      segment.text.length > 2000 ||
      /\[\d+(?:,\s*\d+)*\]/.test(segment.text) ||
      !Array.isArray(segment.source_ids) ||
      !segment.source_ids.length ||
      segment.source_ids.length > 6 ||
      new Set(segment.source_ids).size !== segment.source_ids.length ||
      segment.source_ids.some((id: unknown) => typeof id !== "string" || !lookup.has(id))
    )
      return null;
    for (const id of segment.source_ids) citations.set(id, lookup.get(id)!);
    claims.push({
      claim_id: "answer-" + claims.length,
      text: segment.text.trim(),
      source_ids: segment.source_ids,
    });
    paragraphs.push(`${segment.text.trim().slice(0, 2000)} [${segment.source_ids.join(", ")}]`);
  }
  return { claims, answer: paragraphs.join("\n\n"), citations: [...citations.values()] };
}

// Require the review to cover the precise sources attached to each paragraph.
// An unrelated true sentence elsewhere cannot verify this claim.
export function reviewedAnswer(
  answer: NonNullable<ReturnType<typeof normalizeAskAnswer>>,
  raw: unknown,
) {
  const reviews = (raw as { reviews?: unknown } | null)?.reviews;
  if (!Array.isArray(reviews) || reviews.length !== answer.claims.length) return false;
  return answer.claims.every((claim) => {
    const rows = reviews.filter((r) => r?.claim_id === claim.claim_id);
    if (rows.length !== 1 || rows[0].verdict !== "supported" || !Array.isArray(rows[0].quotes))
      return false;
    const covered = new Set<string>();
    for (const q of rows[0].quotes) {
      if (!Number.isSafeInteger(q?.turn_id) || typeof q.quote !== "string") return false;
      const id = String(q.turn_id);
      const source = answer.citations.find((c) => c.id === id);
      if (
        !source ||
        !claim.source_ids.includes(id) ||
        !source.text.includes(q.quote) ||
        !/[\p{L}\p{N}]/u.test(q.quote) ||
        q.quote.trim().length < Math.min(8, source.text.trim().length)
      )
        return false;
      covered.add(id);
    }
    return claim.source_ids.every((id) => covered.has(id));
  });
}

// A transcript turn number is local to its call. A citation number is local to
// this answer. Expose only the latter to both models, under the key each tool
// expects. The server retains the original navigation targets.
export function modelSources(sources: AskSource[], review = false) {
  const calls = new Map<string, number>();
  return sources.map(({ call_id, id, text, speaker, start_s }) => {
    if (!calls.has(call_id)) calls.set(call_id, calls.size + 1);
    return {
      ...(review ? { turn_id: Number(id) } : { id }),
      call: calls.get(call_id),
      speaker,
      text,
      start_s,
    };
  });
}
