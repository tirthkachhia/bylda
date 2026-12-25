import { buildKeyMomentsTool, buildPlaybookAdherenceTool } from "./analysis-prompt.ts";

// Large optional schemas can elicit long, invented analyses for absent inputs.
export function insightScope(hasPlaybook: boolean, hasMoments: boolean, codes: string[]) {
  const properties = {
    ...(hasPlaybook ? { playbook_adherence: buildPlaybookAdherenceTool(codes) } : {}),
    ...(hasMoments ? { key_moments: buildKeyMomentsTool(codes) } : {}),
  };
  return { properties, required: Object.keys(properties) };
}

export const summaryInstructions =
  "Keep the JSON compact. Use two short factual sentences for summary. Give the most useful strength and improvement only, each with one short, exact source phrase. For observable_conduct choose the clearest evidence per supported category. Use minimal contiguous evidence phrases and short notes. Never repeat the transcript or duplicate examples. Empty lists are appropriate when unsupported. Include every supported compliance issue and agreed next step. Preserve all required guideline and key moment entries.";

export function requireSummary(result: Record<string, unknown> | undefined) {
  if (!result || typeof result.summary !== "string" || !result.summary.trim())
    throw new Error("The model did not return a call summary.");
  return result;
}
