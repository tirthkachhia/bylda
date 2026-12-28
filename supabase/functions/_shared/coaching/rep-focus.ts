import { canonicalRules, type CanonicalKey } from "./canonical-behaviors.ts";

export type RepFocus = { skill: CanonicalKey; missed: number; opportunities: number };

type Reader = {
  rpc(
    name: "coaching_rep_history",
    args: { p_org: string; p_rep: string; p_call: string },
  ): PromiseLike<{ data: unknown; error: unknown }>;
};

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const keys = new Set<string>(canonicalRules.map(({ key }) => key));
type Sample = RepFocus & { position: number };

function isSample(value: unknown): value is Sample {
  if (!value || typeof value !== "object") return false;
  const s = value as Sample;
  return (
    keys.has(s.skill) &&
    Number.isSafeInteger(s.position) &&
    s.position >= 1 &&
    s.position <= 50 &&
    Number.isSafeInteger(s.opportunities) &&
    s.opportunities > 0 &&
    Number.isSafeInteger(s.missed) &&
    s.missed >= 0 &&
    s.missed <= s.opportunities
  );
}

// One row per call and skill. Position 1 is the newest prior call. An absent
// skill is unknown, not a missed opportunity or a successful recovery.
export function selectRepFocus(history: unknown): RepFocus | null {
  if (!Array.isArray(history) || history.length > 50 * keys.size) return null;
  const seen = new Set<string>();
  const rows: Sample[] = [];
  for (const row of history) {
    if (!isSample(row)) return null;
    const id = row.skill + "/" + row.position;
    if (seen.has(id)) return null;
    seen.add(id);
    rows.push(row);
  }
  rows.sort((a, b) => a.position - b.position);
  const candidates = canonicalRules.flatMap(({ key: skill }) => {
    const calls = rows.filter((r) => r.skill === skill);
    const opportunities = calls.reduce((n, c) => n + c.opportunities, 0);
    if (!Number.isSafeInteger(opportunities) || opportunities < 5 || calls.length < 3) return [];
    const recent = calls.slice(0, 4);
    const repeated = recent.filter((c) => c.missed > 0).length;
    // At least two separate recent calls. Two clean opportunities on
    // *different calls* retire an old focus even if one long call dominates.
    if (repeated < 2 || recent.slice(0, 2).every((c) => c.missed === 0)) return [];
    return [
      {
        focus: { skill, missed: calls.reduce((n, c) => n + c.missed, 0), opportunities },
        // Rank by breadth and recency, giving each call one vote. Only real
        // counts, never these internal tie breakers, are exposed to the caller.
        recentShare: repeated / recent.length,
        breadth: calls.filter((c) => c.missed > 0).length / calls.length,
        density: calls.reduce((n, c) => n + c.missed / c.opportunities, 0) / calls.length,
        latest: recent.find((c) => c.missed > 0)!.position,
        calls: calls.length,
      },
    ];
  });
  candidates.sort(
    (a, b) =>
      b.recentShare - a.recentShare ||
      b.breadth - a.breadth ||
      b.density - a.density ||
      a.latest - b.latest ||
      b.calls - a.calls,
  );
  return candidates[0]?.focus ?? null;
}

/** Optional context for a trusted, already authorized call. Never accept request-supplied rep IDs. */
export async function loadRepFocus(
  admin: Reader,
  organizationId: string,
  repId: string,
  callId: string,
): Promise<RepFocus | null> {
  if (![organizationId, repId, callId].every((id) => typeof id === "string" && uuid.test(id)))
    return null;
  try {
    const { data, error } = await admin.rpc("coaching_rep_history", {
      p_org: organizationId,
      p_rep: repId,
      p_call: callId,
    });
    return error ? null : selectRepFocus(data);
  } catch {
    // A deployment in progress or unavailable history must not break call analysis.
    return null;
  }
}
