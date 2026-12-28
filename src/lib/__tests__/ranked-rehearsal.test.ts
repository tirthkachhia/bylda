// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { rankedPracticeGuide } from "../../../supabase/functions/_shared/coaching/lesson-retrieval";
import { jointLibraryEnabled } from "../../../supabase/functions/_shared/coaching/terra-route";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
afterEach(() => vi.unstubAllGlobals());
const turn = (
  turn_id: number,
  text: string,
  speaker: Evidence["speaker"] = "customer",
): Evidence => ({ turn_id, text, speaker, start_s: null, end_s: null });
const source = [
  turn(0, "How long could it take to go live?"),
  turn(1, "Let me check the schedule.", "rep"),
];
const visible = new Set([0, 1]);
it("uses a bounded short-call practice cue only for a visible cited exchange", () => {
  expect(rankedPracticeGuide(source, [0], visible)?.tip).toMatch(/milestone/i);
  expect(rankedPracticeGuide(source, [1], visible)).toBeNull();
  expect(rankedPracticeGuide(source, [0], new Set([0]))).toBeNull();
  const long = [
    ...source,
    ...Array.from({ length: 17 }, (_, i) => turn(i + 2, "Let me check.", "rep")),
  ];
  expect(rankedPracticeGuide(long, [0], new Set(long.map((t) => t.turn_id)))?.tip).toBeUndefined();
});
it("suppresses coaching after an opt-out or withdrawal", () => {
  for (const text of ["Do not call me again.", "That answers my question."]) {
    expect(rankedPracticeGuide([...source, turn(2, text)], [0], new Set([0, 1, 2]))).toBeNull();
  }
});
it("honors the release switch and never enables an unrelated route by default", () => {
  const org = "11111111-1111-4111-8111-111111111111";
  const settings: Record<string, string> = {};
  vi.stubGlobal("Deno", { env: { get: (k: string) => settings[k] } });
  expect(jointLibraryEnabled(org)).toBe(false);
  settings.BYLDA_COACHING_MODE = "joint-v14";
  expect(jointLibraryEnabled(org)).toBe(true);
  settings.BYLDA_JOINT_LIBRARY = "off";
  expect(jointLibraryEnabled(org)).toBe(false);
});
