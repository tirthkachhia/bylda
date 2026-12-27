import { reviewModel } from "../pal/coaching-responses.ts";
import { advanceBehavior } from "./behavior-step.ts";
import {
  advanceDetails,
  makeBrief,
  separateReactions,
  type DetailCheckpoint,
} from "./progressive-analysis.ts";
import { requireSummary } from "./insight-scope.ts";

// Keep usable insights if the provider ends the object before the behavior
// fields. The next lease extracts only those fields, then resumes proof review.
export async function progressiveStep(
  ...[source, ask, o]: Parameters<typeof advanceDetails>
): Promise<DetailCheckpoint> {
  const saved = o.checkpoint?.shared;
  if (saved && !o.checkpoint?.pending && !o.checkpoint?.chunks.length) {
    let brief = saved.brief;
    const state = await advanceBehavior(
      source,
      async (base) => {
        const result = await ask({ ...base, model: reviewModel });
        if (result.toolResult) {
          // A recovery can omit the closing label even when the evidence
          // itself is recoverable. Unknown is never evidence of acceptance.
          result.toolResult.final_state ??= { label: "Unknown", turn_ids: [] };
          const recovered = makeBrief(result.toolResult, source);
          brief = {
            final: recovered.final,
            anchors: [
              ...new Set([...recovered.final, ...saved.brief.anchors, ...recovered.anchors]),
            ].slice(0, 48),
          };
          separateReactions(result.toolResult, source);
        }
        return result;
      },
      o,
    );
    return { ...state, shared: { ...saved, brief } };
  }
  let partial: DetailCheckpoint | undefined;
  const step = await advanceDetails(
    source,
    async (opts) => {
      const result = await ask(opts);
      if (opts.tool?.name === "analyze_once" && result.toolResult) {
        const r = result.toolResult;
        if (!r.context || !r.dimensions || !Array.isArray(r.events)) {
          const insights = requireSummary(r.insights as Record<string, unknown>);
          partial = {
            version: "behavior-step-v1",
            budget: o.budget ?? 16000,
            totalChunks: 1,
            chunks: [],
            pending: null,
            models: [result.model],
            tokensIn: result.tokensIn,
            tokensOut: result.tokensOut,
            shared: { model: result.model, insights, brief: makeBrief(r, source) },
          };
          throw new PartialDetails();
        }
      }
      return result;
    },
    o,
  ).catch((e) => {
    if (e instanceof PartialDetails && partial) return partial;
    throw e;
  });
  return step;
}
class PartialDetails extends Error {}
