// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  boundedNativeStep,
  NativeStepTimeout,
  bridgeBudget,
  nativeModelBudget,
  extractionBudget,
  nativeChunkBudget,
  dispatchAnalysis,
} from "../../../supabase/functions/_shared/coaching/analysis-dispatch";
import { chunkEvidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import { callPAL } from "../../../supabase/functions/_shared/pal/index";
import worker, {
  type Env,
  type TranscribeMessage,
} from "../../../workers/bylda-coaching-transcriber/worker";
import {
  setCoachingStage,
  triggerAnalysis,
} from "../../../workers/bylda-coaching-transcriber/supabase";
const url = "https://project.invalid/functions/v1/analyze-call";
const call = "11111111-1111-4111-8111-111111111111";
const msg: TranscribeMessage = {
  kind: "analyze",
  call_id: call,
  organization_id: "org",
  user_id: "u",
  audio_path: "",
  content_type: "",
};
const makeEnv = () =>
  ({
    SUPABASE_URL: "https://project.invalid",
    COACHING_WORKER_SECRET: "worker",
    SCORE_QUEUE: { sendBatch: vi.fn(async () => {}) },
  }) as unknown as Env;
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("resumable model deadline", () => {
  it("charges setup time against a single shared budget, including an unresponsive local adapter", async () => {
    vi.useFakeTimers();
    const deadline = Date.now() + nativeModelBudget;
    vi.advanceTimersByTime(30_000);
    let finish!: (answer: string) => void;
    const model = vi.fn(
      (_timeout: number) =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const publish = vi.fn();
    const response = boundedNativeStep(deadline, model).then(publish);
    const check = expect(response).rejects.toBeInstanceOf(NativeStepTimeout);
    await vi.advanceTimersByTimeAsync(nativeModelBudget - 30_000);
    await check;
    finish("late");
    await Promise.resolve();
    expect(model).toHaveBeenCalledWith(nativeModelBudget - 30_000);
    expect(publish).not.toHaveBeenCalled();
    expect(bridgeBudget).toBeGreaterThan(nativeModelBudget);
    await expect(boundedNativeStep(deadline, model)).rejects.toBeInstanceOf(NativeStepTimeout);
    expect(model).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("does not call the provider again or change models on abort", async () => {
    const fetcher = vi.fn().mockRejectedValue(new DOMException("timeout", "TimeoutError"));
    vi.stubGlobal("fetch", fetcher);
    await expect(
      boundedNativeStep(Date.now() + 5000, (timeoutMs) =>
        callPAL(
          { systemPrompt: "test", model: "claude-sonnet-4-6", singleAttempt: true, timeoutMs },
          { ANTHROPIC_API_KEY: "fixture" },
        ),
      ),
    ).rejects.toBeInstanceOf(NativeStepTimeout);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});

describe("analysis bridge", () => {
  it.each([
    { status: 409, body: { state: "busy" } },
    { status: 503, body: { state: "retry_step" } },
    { status: 504, body: {} },
  ])("keeps an uncertain step retryable ($status)", async ({ status, body }) => {
    const result = await dispatchAnalysis(url, "key", call, async () =>
      Response.json(body, { status }),
    );
    expect(result.status).toBe(202);
    expect(await result.json()).toEqual({ ok: true, state: "waiting", call_id: call });
  });
  it.each([
    { ok: false },
    { ok: true, call_id: "other" },
    { ok: true, call_id: call },
    { ok: true, call_id: call, state: "processing" },
    { ok: true, call_id: call, state: "processing", completed_chunks: 0, pending_review: false },
    { ok: true, call_id: call, state: "unknown" },
    { ok: true, skipped: "analysis_attempt_superseded" },
  ])("never declares malformed or superseded work complete", async (body) => {
    const result = await dispatchAnalysis(url, "key", call, async () => Response.json(body));
    expect(result.status).toBe(502);
  });
  it("accepts prior summary responses and pending first reviews", async () => {
    for (const body of [
      { objections: 0, next_steps: 1 },
      { state: "processing", completed_chunks: 0, pending_review: true },
    ]) {
      const result = await dispatchAnalysis(url, "key", call, async () =>
        Response.json({ ok: true, call_id: call, ...body }),
      );
      expect(await result.json()).toEqual({
        ok: true,
        call_id: call,
        state: body.state ?? "completed",
      });
    }
  });
  it("does not expose provider messages or treat a torn body as success", async () => {
    const failure = await dispatchAnalysis(url, "key", call, async () =>
      Response.json({ error: "sensitive" }, { status: 502 }),
    );
    expect(failure.status).toBe(502);
    expect(await failure.text()).not.toContain("sensitive");
    const incomplete = await dispatchAnalysis(
      url,
      "key",
      call,
      async () => new Response('{"ok":true'),
    );
    expect((await incomplete.json()).state).toBe("waiting");
  });
});

describe("queue delivery through the bridge", () => {
  it("backs off on a lost reply, continues once on durable progress and stops on cached completion", async () => {
    const inner = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new DOMException("lost", "TimeoutError"))
      .mockImplementationOnce(async () =>
        Response.json({
          ok: true,
          state: "processing",
          call_id: call,
          completed_chunks: 1,
          pending_review: false,
        }),
      )
      .mockImplementationOnce(async () =>
        Response.json({ ok: true, state: "completed", call_id: call, cached: true }),
      );
    const env = makeEnv();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) =>
        dispatchAnalysis(url, "key", call, inner, JSON.parse(String(init.body)).last_attempt),
      ),
    );
    const ack = vi.fn(),
      retry = vi.fn();
    for (const attempts of [1, 2, 1]) {
      await worker.queue({ messages: [{ id: "m", attempts, body: msg, ack, retry }] }, env);
      if (inner.mock.calls.length === 1) {
        expect(ack).not.toHaveBeenCalled();
        expect(retry).toHaveBeenCalledWith({ delaySeconds: 245 });
        expect(env.SCORE_QUEUE.sendBatch).not.toHaveBeenCalled();
      }
    }
    expect(ack).toHaveBeenCalledTimes(2);
    expect(env.SCORE_QUEUE.sendBatch).toHaveBeenCalledTimes(1);
    expect(env.SCORE_QUEUE.sendBatch).toHaveBeenCalledWith([{ body: msg }]);
    expect(inner).toHaveBeenCalledTimes(3);
  });
  it("does not fail an active owner on the last busy delivery or create an unbounded new chain", async () => {
    const env = makeEnv(),
      ack = vi.fn(),
      retry = vi.fn();
    const inner = vi.fn<typeof fetch>(async () =>
      Response.json({ state: "busy" }, { status: 409 }),
    );
    const outer = vi.fn(async (_url: string, init: RequestInit) =>
      dispatchAnalysis(url, "key", call, inner, JSON.parse(String(init.body)).last_attempt),
    );
    vi.stubGlobal("fetch", outer);
    await worker.queue({ messages: [{ id: "m", attempts: 3, body: msg, ack, retry }] }, env);
    expect(JSON.parse(String(inner.mock.calls[0][1]?.body))).toEqual({
      call_id: call,
      resumable: true,
      last_attempt: true,
    });
    expect(ack).not.toHaveBeenCalled();
    expect(outer).toHaveBeenCalledTimes(1);
    expect(env.SCORE_QUEUE.sendBatch).not.toHaveBeenCalled();
    expect(retry).toHaveBeenCalledWith({ delaySeconds: 245 });
  });
  it("will not overwrite an already active or published call with a stale failure", async () => {
    for (const stage of ["analyzing", "analyzed", "analysis_failed"]) {
      const f = vi.fn(async () => Response.json([{ metadata: { coaching_stage: stage } }]));
      await setCoachingStage(makeEnv(), call, "analysis_failed", {}, f);
      expect(f).toHaveBeenCalledTimes(1);
    }
    const f = vi.fn<typeof fetch>(async () =>
      Response.json([{ metadata: { coaching_stage: "transcribed", behavior_request_id: "r" } }]),
    );
    await setCoachingStage(makeEnv(), call, "analysis_failed", {}, f);
    const query = new URL(String(f.mock.calls[1][0])).searchParams;
    expect(query.get("metadata->>coaching_stage")).toBe("eq.transcribed");
    expect(query.get("metadata->>behavior_attempt_id")).toBe("is.null");
    expect(query.get("metadata->>behavior_request_id")).toBe("eq.r");
  });
  it("requires matching call identity on an uncertain dispatch", async () => {
    const f = async () =>
      Response.json({ ok: true, call_id: "other", state: "waiting" }, { status: 202 });
    expect(await triggerAnalysis(makeEnv(), call, f)).toBe(false);
  });
});

it("keeps every turn and stays below the storage ceiling with smaller native chunks", () => {
  const source = Array.from({ length: 94 }, (_, turn_id) => ({
    turn_id,
    speaker: "customer" as const,
    text: "x".repeat(4050),
    start_s: null,
    end_s: null,
  }));
  const plan = chunkEvidence(source, nativeChunkBudget);
  expect(plan.flat()).toEqual(source);
  expect(plan.length).toBeGreaterThan(chunkEvidence(source, 16000).length);
  expect(plan.length).toBeLessThanOrEqual(100);
});
it("rejects over-budget responses even when the event loop is blocked", async () => {
  vi.useFakeTimers();
  const deadline = Date.now() + 5000;
  await expect(
    boundedNativeStep(deadline, async () => {
      vi.setSystemTime(deadline + 1);
      return "late";
    }),
  ).rejects.toBeInstanceOf(NativeStepTimeout);
});
it.each([1, 3])("does not acknowledge a lost continuation at attempt %i", async (attempts) => {
  const env = makeEnv(),
    retry = vi.fn(),
    ack = vi.fn();
  vi.mocked(env.SCORE_QUEUE.sendBatch).mockRejectedValueOnce(new Error("Queue unavailable"));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ ok: true, state: "processing", call_id: call })),
  );
  await worker.queue({ messages: [{ id: "m", attempts, body: msg, ack, retry }] }, env);
  expect(ack).not.toHaveBeenCalled();
  expect(retry).toHaveBeenCalledTimes(1);
});

it("shrinks a stalled initial extraction without moving an existing checkpoint", () => {
  const lease = { startedAt: new Date(0).toISOString(), checkpoint: null };
  const turns = Array.from({ length: 150 }, (_, turn_id) => ({
    turn_id,
    speaker: "rep" as const,
    text: "x".repeat(2500),
    start_s: null,
    end_s: null,
  }));
  expect(extractionBudget(lease, turns.slice(0, 2), 1000)).toBe(8192);
  expect(extractionBudget(lease, turns.slice(0, 2), 245000)).toBe(4096);
  const budget = extractionBudget(lease, turns, 245000);
  const chunks = chunkEvidence(turns, budget);
  expect(chunks.length).toBeLessThanOrEqual(100);
  expect(chunks.flat()).toEqual(turns);
  expect(extractionBudget({ ...lease, checkpoint: { budget: 16000 } }, turns, 260000)).toBe(16000);
});
