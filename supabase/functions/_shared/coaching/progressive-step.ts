import { reviewModel } from "../pal/coaching-responses.ts";
import { advanceBehavior } from "./behavior-step.ts";
import {
  advanceDetails,
  makeBrief,
  separateReactions,
  type DetailCheckpoint,
} from "./progressive-analysis.ts";
import { behaviorTool } from "./behavior-intelligence.ts";
import { requireSummary } from "./insight-scope.ts";

// Only the narrow recovery schema has no dynamic fields. Close every object
// including findings inside arrays. Absent policy evidence is an empty string.
function closedSchema(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(closedSchema);
  const schema = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, closedSchema(v)]));
  if (schema.type === "object" && schema.properties) {
    schema.additionalProperties = false;
    schema.required = Object.keys(schema.properties as object);
  }
  return schema;
}
const recoveryTool = {
  ...behaviorTool,
  parameters: closedSchema(behaviorTool.parameters) as Record<string, unknown>,
};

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
        const result = await ask({
          ...base,
          model: reviewModel,
          tool: recoveryTool,
          strictTool: true,
          systemPrompt:
            base.systemPrompt +
            "\nExtract only behavior evidence. The call summary is already saved. Keep up to four distinct substantive events. Use unknown and empty evidence lists when unsupported. Return empty policy fields unless a supplied source supports them.",
        });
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
