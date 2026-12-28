import type { PALCallOptions, PALResult } from "../pal/types.ts";
import { reviewModel, pilotModel } from "../pal/coaching-responses.ts";

// A Flex capacity rejection has no generated answer. Never replay a completed
// primary call, or retry requests whose billing outcome is unknown.
export async function deliverEvidence(
  options: PALCallOptions,
  queuedFlex: boolean,
  send: (options: PALCallOptions) => Promise<PALResult>,
  allowTerraFallback = false,
) {
  const standard = { ...options, singleAttempt: true };
  if (!queuedFlex) return send(standard);
  // An optional refinement can use spare capacity, never a second attempt.
  if (options.tool?.name === "refine_rehearsal") return send({ ...standard, serviceTier: "flex" });
  try {
    return await send({ ...standard, serviceTier: "flex", timeoutMs: 100000 });
  } catch (error) {
    if (
      (options.model !== reviewModel && !(allowTerraFallback && options.model === pilotModel)) ||
      !(error instanceof Error) ||
      error.message !== "Coaching model unavailable (429)"
    )
      throw error;
    return send(standard);
  }
}
