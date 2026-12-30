import { expect, it } from "vitest";
import { recordingError } from "../coaching/recording-error";

it("does not ask a customer to upload the same audio again for a provider credential failure", () => {
  for (const raw of [
    'Gemini upload start failed: 400 {"reason":"API_KEY_INVALID","message":"private"}',
    "Gemini upload failed: 403 private",
    "Transcription credentials need administrator attention. The recording is saved.",
  ]) {
    const result = recordingError(raw);
    expect(result?.canReupload).toBe(false);
    expect(result?.message).toMatch(/administrator/);
    expect(result?.message).not.toMatch(/private|Gemini|API_KEY/);
  }
});
it("keeps actionable errors and hides raw provider responses", () => {
  expect(recordingError(null)).toBeNull();
  expect(recordingError("Too little speech was transcribed to review")?.canReupload).toBe(true);
  expect(recordingError("Gemini generate failed: 503 private")?.message).not.toMatch(/private/);
});

it("allows a saved recording retry after an old timeout without exposing the provider response", () => {
  expect(recordingError("Gemini generate failed: 524 private details")).toEqual({
    message: "Transcription timed out. Your original recording is saved.",
    canReupload: true,
  });
});
