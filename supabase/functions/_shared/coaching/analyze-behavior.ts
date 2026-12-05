import type { ApprovedPolicy, Evidence } from "./behavior-intelligence.ts";
import {
  advanceBehavior,
  behaviorStepComplete,
  completedBehavior,
  type BehaviorCheckpoint,
} from "./behavior-step.ts";
export type BehaviorAsk = (input: {
  systemPrompt: string;
  userPrompt: string;
  tool: { name: string; description: string; parameters: Record<string, unknown> };
  maxTokens: number;
}) => Promise<{
  toolResult?: Record<string, unknown>;
  model: string;
  tokensIn: number;
  tokensOut: number;
}>;

/** The synchronous adapter remains for tests and callers without a persistence boundary. */
export async function analyzeBehavior(
  source: Evidence[],
  ask: BehaviorAsk,
  reviewedExamples: Array<{ family: string; interpretation: string; coaching_action: string }> = [],
  priorContext = "No sourced prior context available.",
  policies: ApprovedPolicy[] = [],
  outputLanguage = "English",
) {
  let checkpoint: BehaviorCheckpoint | undefined;
  do {
    checkpoint = await advanceBehavior(source, ask, {
      reviewedExamples,
      priorContext,
      policies,
      outputLanguage,
      checkpoint,
      budget: 32000,
    });
  } while (!behaviorStepComplete(source, checkpoint));
  return completedBehavior(source, checkpoint, outputLanguage);
}
