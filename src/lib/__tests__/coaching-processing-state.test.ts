import { expect, it } from "vitest";
import { coachingProcessingState } from "../../../supabase/functions/_shared/coaching/processing-state";
const now = Date.parse("2026-12-05T21:00:00Z");
it("blocks duplicate analysis while a processing job has a recent heartbeat", () => {
  expect(coachingProcessingState("analyzing", "2026-12-05T20:59:00Z", now)).toEqual({
    processing: true,
    unconfirmed: false,
    canRetry: false,
  });
});
it("allows an explicit recovery for old or absent progress without declaring a failed job", () => {
  for (const timestamp of [null, "invalid", "2026-10-31T20:59:00Z"])
    expect(coachingProcessingState("analyzing", timestamp, now)).toEqual({
      processing: true,
      unconfirmed: true,
      canRetry: true,
    });
});
it("allows completed and failed saved sources to be analyzed again", () => {
  for (const stage of ["analyzed", "analysis_failed", null])
    expect(coachingProcessingState(stage, "2026-12-05T20:59:00Z", now).canRetry).toBe(true);
});
