// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import worker, {
  parseEnqueueItems,
  processMessage,
  type Env,
  type TranscribeMessage,
} from "../../../workers/bylda-coaching-transcriber/worker";

const item: TranscribeMessage = {
  call_id: "11111111-1111-1111-1111-111111111111",
  organization_id: "22222222-2222-2222-2222-222222222222",
  user_id: "33333333-3333-3333-3333-333333333333",
  audio_path: "org/user/call.mp3",
  content_type: "audio/mpeg",
};

function makeEnv() {
  const sendBatch = vi.fn(async () => {});
  const sendScore = vi.fn(async () => {});
  const env = {
    SUPABASE_URL: "https://proj.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "SERVICE",
    COACHING_WORKER_SECRET: "s3cret",
    TRANSCRIBE_QUEUE: { sendBatch } as unknown as Env["TRANSCRIBE_QUEUE"],
    SCORE_QUEUE: { sendBatch: sendScore } as unknown as Env["SCORE_QUEUE"],
  } as Env;
  return { env, sendBatch, sendScore };
}

const post = (body: unknown, secret?: string) =>
  new Request("https://worker.example/enqueue", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
    },
    body: JSON.stringify(body),
  });

describe("parseEnqueueItems", () => {
  it("accepts well-formed items and rejects bad ones", () => {
    expect(parseEnqueueItems({ items: [item] })).toEqual([{ ...item, kind: "transcribe" }]);
    // score-only messages need no audio
    expect(
      parseEnqueueItems({
        items: [
          {
            kind: "score",
            call_id: item.call_id,
            organization_id: item.organization_id,
            user_id: item.user_id,
          },
        ],
      }),
    ).toEqual([
      {
        kind: "score",
        call_id: item.call_id,
        organization_id: item.organization_id,
        user_id: item.user_id,
        audio_path: "",
        content_type: "",
      },
    ]);
    expect(parseEnqueueItems({ items: [{ ...item, kind: "bogus" }] })).toBeNull();
    expect(parseEnqueueItems({ items: [] })).toBeNull();
    expect(parseEnqueueItems({ items: [{ ...item, call_id: "nope" }] })).toBeNull();
    expect(parseEnqueueItems({ items: [{ ...item, audio_path: "../etc/passwd" }] })).toBeNull();
    expect(parseEnqueueItems({ items: [{ ...item, user_id: undefined }] })).toBeNull();
    expect(parseEnqueueItems({ items: Array(51).fill(item) })).toBeNull();
    expect(parseEnqueueItems(null)).toBeNull();
  });
});

describe("queue delivery and retry safety", () => {
  afterEach(() => vi.restoreAllMocks());

  function delivery(attempts: number, body = item) {
    return {
      id: "delivery",
      body,
      timestamp: new Date(Date.now() - 500),
      attempts,
      ack: vi.fn(),
      retry: vi.fn(),
    };
  }

  it.each([
    ["transcribe", 1, 2],
    ["score", 1, 2],
    ["transcribe", 2, 8],
    ["score", 3, 80],
  ] as const)(
    "retries %s preparation attempt %d after %ds without starting model work",
    async (kind, attempts, delaySeconds) => {
      const { env, sendScore } = makeEnv();
      const fetcher = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async () => new Response(null, { status: 503 }));
      const info = vi.spyOn(console, "info").mockImplementation(() => {});
      const message = delivery(attempts, { ...item, kind });
      await worker.queue({ messages: [message] }, env);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(String(fetcher.mock.calls[0][0])).toContain("/rest/v1/");
      expect(sendScore).not.toHaveBeenCalled();
      expect(message.retry).toHaveBeenCalledWith({ delaySeconds });
      expect(message.ack).not.toHaveBeenCalled();
      const report = info.mock.calls[0][0];
      expect(report).toMatchObject({
        event: "coaching_queue_delivery",
        kind,
        attempt: attempts,
        result: "preparation_retry",
        delay_seconds: delaySeconds,
      });
      expect(report.age_ms).toBeGreaterThanOrEqual(500);
      expect(report.work_ms).toBeGreaterThanOrEqual(0);
      expect(Object.keys(report).sort()).toEqual([
        "age_ms",
        "attempt",
        "delay_seconds",
        "event",
        "kind",
        "result",
        "work_ms",
      ]);
    },
  );

  function bridge(receipt: () => Response, savedAtDisconnect = false) {
    let saved = false;
    const transcribe = vi.fn(receipt);
    const release = vi.fn();
    const patches: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/call_transcripts"))
        return Response.json(savedAtDisconnect ? [{ id: "receipt" }] : []);
      if (path.endsWith("/claim_coaching_transcription"))
        return Response.json(saved ? "saved" : "claimed");
      if (path.endsWith("/release_coaching_transcription")) {
        release(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      }
      if (path.endsWith("/calls")) {
        if (init?.method !== "PATCH")
          return Response.json([{ metadata: { coaching_stage: "transcribing" } }]);
        patches.push(JSON.parse(String(init.body)).metadata);
        return new Response(null, { status: 204 });
      }
      if (path.endsWith("/coaching-transcribe")) return transcribe();
      throw new Error("Unexpected fixture request");
    });
    return {
      transcribe,
      release,
      patches,
      save: () => {
        saved = true;
      },
    };
  }

  it("holds the reservation after a torn stream, then recovers one saved transcript without another provider call", async () => {
    const { env, sendScore } = makeEnv();
    env.BYLDA_COACHING_MODE = "joint-v14";
    const { transcribe, release, save } = bridge(() => new Response('{"saved":'));
    const first = delivery(1);
    await worker.queue({ messages: [first] }, env);
    expect(first.retry.mock.calls[0][0].delaySeconds).toBeGreaterThanOrEqual(350);
    expect(first.ack).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(sendScore).not.toHaveBeenCalled();
    save();
    const second = delivery(2);
    await worker.queue({ messages: [second] }, env);
    expect(second.ack).toHaveBeenCalledOnce();
    expect(second.retry).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith({ p_call: item.call_id, p_delivery: "delivery" });
    expect(transcribe).toHaveBeenCalledOnce();
    expect(sendScore).toHaveBeenCalledOnce();
    expect(sendScore).toHaveBeenCalledWith([{ body: expect.objectContaining({ kind: "score" }) }]);
  });

  it("recovers a committed transcript immediately after a lost response", async () => {
    const { env, sendScore } = makeEnv();
    const { release, transcribe, patches } = bridge(
      () => new Response(null, { status: 504 }),
      true,
    );
    const message = delivery(1);
    await worker.queue({ messages: [message] }, env);
    expect(patches.at(-1)).toMatchObject({
      coaching_stage: "scoring",
      transcription_status: "completed",
    });
    expect(transcribe).toHaveBeenCalledOnce();
    expect(sendScore).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
  });

  it("keeps ordinary backoff for an explicit transient bridge failure", async () => {
    const { env, sendScore } = makeEnv();
    const { release } = bridge(() => Response.json({ retry: true }));
    const message = delivery(2);
    await worker.queue({ messages: [message] }, env);
    expect(release).toHaveBeenCalledOnce();
    expect(message.retry).toHaveBeenCalledWith({ delaySeconds: 60 });
    expect(message.ack).not.toHaveBeenCalled();
    expect(sendScore).not.toHaveBeenCalled();
  });

  it("records a definitive recording error without retrying or scoring", async () => {
    const { env, sendScore } = makeEnv();
    const { release, patches } = bridge(() => Response.json({ error: "Upload TXT" }));
    const message = delivery(1);
    await worker.queue({ messages: [message] }, env);
    expect(patches.at(-1)).toMatchObject({
      coaching_stage: "failed",
      transcription_status: "failed",
      coaching_error: "Upload TXT",
    });
    expect(release).toHaveBeenCalledOnce();
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
    expect(sendScore).not.toHaveBeenCalled();
  });
});

describe("worker fetch", () => {
  it("queues a retained analysis continuation before acknowledging and retries queue failure", async () => {
    const { env, sendScore } = makeEnv();
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json({ ok: true, state: "processing" }));
    try {
      const message = { ...item, kind: "analyze" as const };
      expect(await processMessage(message, env)).toBe("done");
      expect(sendScore).toHaveBeenCalledWith([{ body: message }]);
      sendScore.mockRejectedValueOnce(new Error("Queue unavailable"));
      await expect(processMessage(message, env)).rejects.toThrow("Queue unavailable");
    } finally {
      fetcher.mockRestore();
    }
  });
  it("answers /health", async () => {
    const { env } = makeEnv();
    const res = await worker.fetch(new Request("https://worker.example/health"), env);
    expect(res.status).toBe(200);
  });

  it("rejects a missing or wrong secret", async () => {
    const { env, sendBatch } = makeEnv();
    expect((await worker.fetch(post({ items: [item] }), env)).status).toBe(401);
    expect((await worker.fetch(post({ items: [item] }, "wrong"), env)).status).toBe(401);
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it("rejects malformed bodies with 400", async () => {
    const { env, sendBatch } = makeEnv();
    const res = await worker.fetch(post({ items: [{ ...item, call_id: "x" }] }, "s3cret"), env);
    expect(res.status).toBe(400);
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it("enqueues one message per item", async () => {
    const { env, sendBatch } = makeEnv();
    const second = { ...item, call_id: "44444444-4444-4444-4444-444444444444" };
    const res = await worker.fetch(post({ items: [item, second] }, "s3cret"), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ queued: 2 });
    expect(sendBatch).toHaveBeenCalledWith([
      { body: { ...item, kind: "transcribe" } },
      { body: { ...second, kind: "transcribe" } },
    ]);
  });

  it("returns 404 for anything else", async () => {
    const { env } = makeEnv();
    const res = await worker.fetch(new Request("https://worker.example/other"), env);
    expect(res.status).toBe(404);
  });
});

it("schedules one pilot coach after extraction, alongside independent review", async () => {
  const { env, sendScore } = makeEnv();
  env.BYLDA_PROGRESSIVE_ORG = item.organization_id;
  const msg = { ...item, kind: "analyze" as const };
  const continuation = { ...msg, progressiveQueued: true };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ ok: true, state: "processing" }))
    .mockImplementationOnce(async () =>
      Response.json({ ok: true, state: "processing", pending_behavior: true }),
    );
  try {
    await processMessage(msg, env);
    expect(sendScore).toHaveBeenNthCalledWith(1, [{ body: msg }]);
    await processMessage(msg, env);
    expect(sendScore).toHaveBeenNthCalledWith(2, [
      { body: { ...msg, kind: "canonical" } },
      { body: continuation },
    ]);
    await processMessage(continuation, env);
    expect(sendScore).toHaveBeenNthCalledWith(3, [{ body: continuation }]);
    expect(parseEnqueueItems({ items: [continuation] })?.[0].progressiveQueued).toBeUndefined();
  } finally {
    fetcher.mockRestore();
  }
});

it("lets the bridge dispatch the final review exactly once on the main route", async () => {
  const { env, sendScore } = makeEnv();
  env.BYLDA_COACHING_MODE = "joint-v14";
  const msg = { ...item, kind: "analyze" as const };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementationOnce(async () => Response.json({ ok: true, state: "processing" }))
    .mockImplementationOnce(async () => Response.json({ ok: true, state: "completed" }));
  try {
    await processMessage(msg, env);
    await processMessage(msg, env);
    expect(sendScore.mock.calls).toEqual([[[{ body: msg }]]]);
  } finally {
    fetcher.mockRestore();
  }
});
