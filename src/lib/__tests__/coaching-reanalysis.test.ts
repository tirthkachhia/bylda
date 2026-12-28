// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  analyze: vi.fn(async () => true),
  canonical: vi.fn(async () => true),
  transcribe: vi.fn(),
  score: vi.fn(),
  stage: vi.fn(),
  claim: vi.fn(async () => "saved"),
}));
vi.mock("../../../workers/bylda-coaching-transcriber/supabase", () => ({
  triggerAnalysis: state.analyze,
  triggerCanonicalAnalysis: state.canonical,
  requestTranscript: state.transcribe,
  setCoachingStage: state.stage,
  transcriptionClaim: state.claim,
}));
vi.mock("../../../workers/bylda-coaching-transcriber/score", () => ({ scoreChunk: state.score }));
import {
  processMessage,
  parseEnqueueItems,
  type Env,
} from "../../../workers/bylda-coaching-transcriber/worker";
import worker from "../../../workers/bylda-coaching-transcriber/worker";
const item = {
  kind: "analyze" as const,
  call_id: "11111111-1111-4111-8111-111111111111",
  organization_id: "22222222-2222-4222-8222-222222222222",
  user_id: "33333333-3333-4333-8333-333333333333",
  audio_path: "",
  content_type: "",
};
describe("saved-transcript re-analysis", () => {
  it("processes canonical evidence independently from exchange scoring and legacy analysis", async () => {
    const request = { ...item, kind: "canonical" as const };
    expect(parseEnqueueItems({ items: [request] })).toEqual([request]);
    await expect(processMessage(request, {} as Env)).resolves.toBe("done");
    expect(state.canonical).toHaveBeenCalledWith({}, item.call_id);
    expect(state.analyze).not.toHaveBeenCalled();
    expect(state.transcribe).not.toHaveBeenCalled();
  });
  it("accepts an analysis-only queue item without audio", () => {
    expect(parseEnqueueItems({ items: [item] })).toEqual([item]);
  });
  it("runs only the analyzer, without downloading audio, transcribing, or rescoring exchanges", async () => {
    await expect(processMessage(item, {} as Env)).resolves.toBe("done");
    expect(state.analyze).toHaveBeenCalledWith({}, item.call_id);
    expect(state.transcribe).not.toHaveBeenCalled();
    expect(state.score).not.toHaveBeenCalled();
  });
  it("keeps a failed analysis retryable rather than acknowledging success", async () => {
    state.analyze.mockResolvedValueOnce(false);
    await expect(processMessage(item, {} as Env)).rejects.toThrow("did not complete");
  });
  it("hands scoring off to a separate retryable analysis message", async () => {
    state.score.mockResolvedValueOnce({ status: "skipped", reason: "No exchange provider" });
    state.stage.mockResolvedValue(undefined);
    const sendBatch = vi.fn(async () => undefined);
    await processMessage({ ...item, kind: "score" }, {
      SCORE_QUEUE: { sendBatch },
    } as unknown as Env);
    expect(sendBatch).toHaveBeenCalledWith([
      { body: { ...item, kind: "analyze", chunk: undefined } },
    ]);
  });
  it("retries failed analysis and retains visible failure after exhaustion", async () => {
    const ack = vi.fn(),
      retry = vi.fn();
    state.analyze.mockResolvedValue(false);
    state.stage.mockResolvedValue(undefined);
    await worker.queue({ messages: [{ body: item, attempts: 1, ack, retry }] }, {} as Env);
    expect(ack).not.toHaveBeenCalled();
    expect(retry).toHaveBeenCalledWith({ delaySeconds: 30 });
    await worker.queue({ messages: [{ body: item, attempts: 3, ack, retry }] }, {} as Env);
    expect(state.stage).toHaveBeenCalledWith({}, item.call_id, "analysis_failed", {
      coaching_error: "Saved-transcript analysis did not complete",
    });
    expect(ack).toHaveBeenCalledTimes(1);
    state.analyze.mockResolvedValue(true);
  });
  it("reuses a saved transcript after a queue retry instead of transcribing again", async () => {
    const sendBatch = vi.fn(async () => undefined);
    await processMessage(
      { ...item, kind: "transcribe", audio_path: "saved.mp3" },
      { SCORE_QUEUE: { sendBatch } } as unknown as Env,
      "stable-queue-id",
    );
    expect(state.claim).toHaveBeenCalled();
    expect(state.transcribe).not.toHaveBeenCalled();
    expect(sendBatch).toHaveBeenCalled();
  });
});

it("keeps exchange scoring on the main audio route, leaving canonical review to the bridge", async () => {
  const sendBatch = vi.fn(async () => undefined);
  const env = { BYLDA_COACHING_MODE: "joint-v14", SCORE_QUEUE: { sendBatch } } as unknown as Env;
  await processMessage({ ...item, kind: "transcribe", audio_path: "saved.mp3" }, env);
  expect(sendBatch.mock.calls).toEqual([
    [[{ body: { ...item, kind: "score", chunk: undefined } }]],
  ]);
});

it("leases a new upload once, persists the receipt and runs scoring", async () => {
  state.claim.mockResolvedValueOnce("claimed");
  state.transcribe.mockResolvedValueOnce(null);
  const sendBatch = vi.fn();
  const env = { BYLDA_COACHING_MODE: "joint-v14", SCORE_QUEUE: { sendBatch } } as unknown as Env;
  await processMessage({ ...item, kind: "transcribe", audio_path: "call.mp3" }, env, "lease");
  expect(state.transcribe).toHaveBeenCalledWith(env, item.call_id, "lease");
  expect(state.stage).toHaveBeenCalledWith(env, item.call_id, "scoring", {
    transcription_status: "completed",
  });
  expect(sendBatch.mock.calls[0][0][0].body.kind).toBe("score");
  expect(state.claim).toHaveBeenLastCalledWith(
    env,
    { p_call: item.call_id, p_delivery: "lease" },
    true,
  );
});
