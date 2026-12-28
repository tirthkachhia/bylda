import { groundedRehearsal, respectsDeferral } from "./joint-coach.ts";
import { pilotEnabled, pilotModel } from "../pal/coaching-responses.ts";
import { screenedField, type SalesVersion } from "./sales-context.ts";
import { terraRevision, type terraFirst } from "./terra-first.ts";
import type { Evidence } from "./behavior-intelligence.ts";

// Test writers require a local backend and an exact workspace. The
// canonical handler independently requires an authenticated worker.
export function localWriterTest(org: string) {
  return (
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(org) &&
    Deno.env.get("BYLDA_PRACTICE_WRITER_TEST_ORG") === org &&
    /^(?:https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?|https:\/\/mock\.invalid)\/?$/.test(
      Deno.env.get("SUPABASE_URL") ?? "",
    )
  );
}
// Never take rollout scope, keys or offer defaults from request parameters.
// Global release has an explicit off switch. Never accept a mode from a client.
export function mainRoute(org: string) {
  return (
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(org) &&
    Deno.env.get("BYLDA_COACHING_MODE") === "joint-v14"
  );
}
export function coachingKey() {
  return Deno.env.get("BYLDA_COACHING_API_KEY") || Deno.env.get("OPENAI_API_KEY");
}
export function flexEnabled(org: string) {
  return mainRoute(org) || Deno.env.get("BYLDA_TERRA_FLEX_ORG") === org;
}
export function defaultOffer(org: string) {
  return mainRoute(org)
    ? "Use only the product or service explicitly discussed in this conversation. Do not assume an offer or a goal."
    : Deno.env.get("BYLDA_TERRA_FIRST_OFFER");
}
export function terraEnabled(org: string) {
  return mainRoute(org) || pilotEnabled(org, Deno.env.get("BYLDA_TERRA_FIRST_ORG"));
}
export function evidenceEnabled(org: string) {
  return (
    mainRoute(org) ||
    (terraEnabled(org) && pilotEnabled(org, Deno.env.get("BYLDA_TERRA_EVIDENCE_ORG")))
  );
}
export function jointEnabled(org: string) {
  return (
    mainRoute(org) ||
    (evidenceEnabled(org) && pilotEnabled(org, Deno.env.get("BYLDA_JOINT_COACH_ORG")))
  );
}
export function progressiveEnabled(org: string) {
  return (
    evidenceEnabled(org) ||
    (terraEnabled(org) && pilotEnabled(org, Deno.env.get("BYLDA_PROGRESSIVE_ORG")))
  );
}
export function routedProvider(enabled: boolean) {
  return enabled
    ? { OPENAI_API_KEY: coachingKey() }
    : { ANTHROPIC_API_KEY: Deno.env.get("ANTHROPIC_API_KEY") };
}
export function routedModel(enabled: boolean) {
  return enabled ? { model: pilotModel } : {};
}
export async function terraOffer(
  sales: SalesVersion | null,
  fallback?: string,
  revision = terraRevision,
) {
  const offer = sales ? (sales.context.enabled ? sales.context.offer : "") : fallback?.trim();
  if (!offer || !screenedField(offer) || offer.length > 600) return null;
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([offer, sales?.version ?? null, revision])),
  );
  return {
    offer,
    key: Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join(""),
  };
}
type TerraResult = Awaited<ReturnType<typeof terraFirst>>;
type Packet = Pick<TerraResult, "revision" | "practice"> & {
  finding: TerraResult["finding"] & { actionEvidence?: number[] };
};
export function currentPacket(
  results: unknown,
  source: Evidence[],
  revision = terraRevision,
  allowLocalWriter = false,
) {
  if (!Array.isArray(results) || results.length !== 1 || results[0]?.complete !== true) return null;
  const packet: Packet = results[0].terra;
  if (packet?.revision !== revision || !packet.finding) return null;
  const { finding, practice } = packet;
  if (
    !Array.isArray(finding.evidence) ||
    !finding.evidence.length ||
    finding.evidence.some((id) => !Number.isSafeInteger(id) || !source[id])
  )
    return null;
  if (finding.actionEvidence !== undefined) {
    const action = finding.actionEvidence;
    if (
      !Array.isArray(action) ||
      action.some(
        (id) =>
          !Number.isSafeInteger(id) || !finding.evidence.includes(id) || source[id]?.turn_id !== id,
      )
    )
      return null;
    if (
      practice &&
      (practice.finding?.next !== finding.next ||
        JSON.stringify(practice.finding.actionEvidence) !== JSON.stringify(action))
    )
      return null;
  } else if (practice?.finding?.actionEvidence !== undefined) return null;
  if (
    practice &&
    (source[practice.turn]?.speaker !== "customer" || !finding.evidence.includes(practice.turn))
  )
    return null;
  // Saved jobs predate the current permission checks. A stale script
  // must not erase the verified finding or start generation on read.
  const usable =
    practice &&
    (!practice.method?.tailored || allowLocalWriter) &&
    groundedRehearsal(
      source,
      [
        practice.scenario,
        practice.question,
        practice.when,
        practice.follow,
        practice.alternate?.when,
        practice.alternate?.follow,
      ]
        .filter(Boolean)
        .join(" "),
    ) &&
    respectsDeferral(
      source,
      practice.question,
      [practice.follow, practice.alternate?.follow].filter(Boolean).join(" "),
    );
  return {
    shared: true,
    canGenerate: false,
    state: usable ? "available" : "withheld",
    practice: usable ? practice : undefined,
    finding: usable ? undefined : finding,
  };
}
