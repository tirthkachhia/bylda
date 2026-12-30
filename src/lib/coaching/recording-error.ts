/** Old workers persisted provider errors. Don't show bodies, request details or links. */
export function recordingError(error: string | null) {
  if (!error) return null;
  if (
    /API_KEY_INVALID|API key not valid|transcription credentials|Gemini .*failed: (401|403)/i.test(
      error,
    )
  ) {
    return {
      message: "Your recording is saved. An administrator needs to reconnect transcription.",
      canReupload: false,
    };
  }
  if (/^Gemini (?:generate|upload).*failed: (?:408|504|524)\b/i.test(error)) {
    return {
      message: "Transcription timed out. Your original recording is saved.",
      canReupload: true,
    };
  }
  if (/Gemini|provider error|https?:|Bearer |\{/.test(error)) {
    return {
      message: "Recording processing was interrupted. Contact your administrator.",
      canReupload: false,
    };
  }
  return { message: error, canReupload: true };
}
