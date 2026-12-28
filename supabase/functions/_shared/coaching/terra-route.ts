import { reviewAppointment } from "./appointment.ts";
import { attributePractice } from "./practice-attribution.ts";
import { scopeAssent } from "./assent-scope.ts";
import {
  groundedRehearsal,
  jointCoachRevision,
  respectsDeferral,
  reviewCoachingFinding,
} from "./joint-coach.ts";
import { supportedPractice } from "./claim-support.ts";
import { reviewCommercialCopy } from "./commercial-commitments.ts";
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
// Honor explicit opt-outs. By default only the released production route
// uses the ranked library. Workspace disablement is checked by the caller.
export function jointLibraryEnabled(org: string) {
  const mode = Deno.env.get("BYLDA_JOINT_LIBRARY");
  return mode === "on" || (mode === undefined && mainRoute(org));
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
  finding: TerraResult["finding"] & { actionEvidence?: number[]; proofEvidence?: number[] };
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
  const { finding, practice: original } = packet;
  const joint = revision === jointCoachRevision;
  if (
    typeof finding.next !== "string" ||
    (joint && (typeof finding.need !== "string" || typeof finding.coaching !== "string")) ||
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
      original &&
      (original.finding?.next !== finding.next ||
        JSON.stringify(original.finding.actionEvidence) !== JSON.stringify(action))
    )
      return null;
  } else if (original?.finding?.actionEvidence !== undefined) return null;
  if (
    original &&
    (source[original.turn]?.speaker !== "customer" || !finding.evidence.includes(original.turn))
  )
    return null;
  const proof = finding.proofEvidence ?? finding.evidence;
  if (!Array.isArray(proof) || proof.some((id) => !finding.evidence.includes(id))) return null;
  const practice =
    joint &&
    original &&
    typeof original.scenario === "string" &&
    typeof original.question === "string"
      ? { ...original, ...attributePractice(source, proof, original.scenario, original.question) }
      : original;
  const action = finding.actionEvidence ?? [];
  const next = joint
    ? scopeAssent(reviewCommercialCopy(finding.next, action, source), action, source) ||
      "No next action could be verified."
    : finding.next;
  const appointment = joint ? reviewAppointment(next, source) : undefined;
  const reviewed = joint
    ? {
        ...finding,
        ...reviewCoachingFinding(finding, proof, source),
        next,
        ...(appointment
          ? {
              next: appointment.text || "No next action could be verified.",
              actionEvidence: appointment.evidence,
              evidence: [...new Set([...proof, ...appointment.evidence])],
            }
          : {}),
      }
    : finding;
  const alternate = practice?.alternate;
  const validAlternate =
    alternate && (!joint || supportedPractice(source, proof, [alternate.when, alternate.follow]))
      ? alternate
      : undefined;
  const lines = practice
    ? [
        practice.scenario,
        practice.question,
        practice.when,
        practice.follow,
        validAlternate?.when,
        validAlternate?.follow,
      ].filter((line): line is string => typeof line === "string" && !!line)
    : [];
  // Preserve reviewed evidence without starting inference or changing
  // stored records when an older script fails the current verifier.
  const usable =
    practice &&
    (!practice.method?.tailored || allowLocalWriter) &&
    (!joint || supportedPractice(source, proof, lines)) &&
    groundedRehearsal(source, lines.join(" ")) &&
    respectsDeferral(
      source,
      practice.question,
      [practice.follow, validAlternate?.follow].filter(Boolean).join(" "),
    );
  return {
    shared: true,
    canGenerate: false,
    state: usable ? "available" : "withheld",
    practice: usable
      ? joint
        ? { ...practice, ...(alternate ? { alternate: validAlternate } : {}), finding: reviewed }
        : practice
      : undefined,
    finding: usable ? undefined : reviewed,
  };
}
