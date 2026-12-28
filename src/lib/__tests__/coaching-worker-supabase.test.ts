// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  requestTranscript,
  getCallMetadata,
  setCoachingStage,
  triggerAnalysis,
  triggerCanonicalAnalysis,
} from "../../../workers/bylda-coaching-transcriber/supabase";
import type { BaseEnv } from "../../../workers/bylda-coaching-transcriber/env";

const env = {
  SUPABASE_URL: "https://proj.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "SERVICE",
} as BaseEnv;

describe("canonical source chunk continuation", () => {
  it("follows retained chunk continuations until a complete run is published", async () => {
    const responses = [
      { state: "processing", nextChunk: 1 },
      { state: "completed", runId: "retained-run" },
    ];
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify(responses.shift()), { status: 200 }),
    );
    expect(
      await triggerCanonicalAnalysis(
        { ...env, COACHING_WORKER_SECRET: "shared" },
        "call-1",
        fetcher,
      ),
    ).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0]?.length).toBe(2);
  });
  it("leaves busy and failed leases retryable without claiming success", async () => {
    expect(
      await triggerCanonicalAnalysis(
        env,
        "call-1",
        vi.fn(async () => new Response('{"state":"busy"}')),
      ),
    ).toBe(false);
    expect(
      await triggerCanonicalAnalysis(
        env,
        "call-1",
        vi.fn(async () => new Response("failure", { status: 502 })),
      ),
    ).toBe(false);
  });
});

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });

function fetchSequence(responses: Response[]) {
  const queue = [...responses];
  return vi.fn(async () => {
    const next = queue.shift();
    if (!next) throw new Error("fetch called more times than expected");
    return next;
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

const requestOf = (f: ReturnType<typeof vi.fn>, call: number) =>
  f.mock.calls[call] as unknown as [string, RequestInit];

describe("getCallMetadata / setCoachingStage", () => {
  it.each(["scoring", "transcribed", "analyzing", "analyzed", "analysis_failed"])(
    "does not replace %s with a stale recording error",
    async (coaching_stage) => {
      const f = fetchSequence([json([{ metadata: { coaching_stage } }])]);
      await setCoachingStage(env, "c", "failed", { transcription_status: "failed" }, f);
      expect(f).toHaveBeenCalledTimes(1);
    },
  );

  it("guards terminal failures against a newer stage or heartbeat", async () => {
    const f = fetchSequence([
      json([{ metadata: { coaching_stage: "scoring", coaching_updated_at: "start" } }]),
      json([]),
    ]);
    await setCoachingStage(env, "c", "failed", { coaching_error: "Score queue unavailable" }, f);
    const query = new URL(requestOf(f, 1)[0]).searchParams;
    expect(query.get("metadata->>coaching_stage")).toBe("eq.scoring");
    expect(query.get("metadata->>coaching_updated_at")).toBe("eq.start");
    expect(query.get("metadata->>behavior_attempt_id")).toBe("is.null");
  });
  it("merges existing metadata and writes the stage", async () => {
    const f = fetchSequence([
      json([{ metadata: { audio_path: "a.mp3", transcription_status: "queued" } }]),
      new Response(null, { status: 204 }),
    ]);
    await setCoachingStage(env, "call-1", "transcribing", { coaching_error: null }, f);
    const [readUrl] = requestOf(f, 0);
    expect(readUrl).toBe("https://proj.supabase.co/rest/v1/calls?id=eq.call-1&select=metadata");
    const [writeUrl, init] = requestOf(f, 1);
    expect(writeUrl).toBe("https://proj.supabase.co/rest/v1/calls?id=eq.call-1");
    expect(init.method).toBe("PATCH");
    const body = JSON.parse(init.body as string);
    expect(body.metadata).toMatchObject({
      audio_path: "a.mp3",
      transcription_status: "queued",
      coaching_stage: "transcribing",
      coaching_error: null,
    });
    expect(typeof body.metadata.coaching_updated_at).toBe("string");
  });

  it("returns an empty object when the call has no metadata", async () => {
    expect(await getCallMetadata(env, "c", fetchSequence([json([{ metadata: null }])]))).toEqual(
      {},
    );
    expect(await getCallMetadata(env, "c", fetchSequence([json([])]))).toEqual({});
  });
});

describe("triggerAnalysis", () => {
  it("returns retained progress for a separate continuation delivery", async () => {
    const f = fetchSequence([
      json({ ok: true, state: "processing" }),
      json({ ok: true, state: "processing" }),
      json({ ok: true, state: "completed" }),
    ]);
    expect(await triggerAnalysis(env, "c", f)).toBe("processing");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("rejects failed, busy or malformed step results", async () => {
    expect(
      await triggerAnalysis(env, "c", fetchSequence([new Response("failed", { status: 502 })])),
    ).toBe(false);
    expect(await triggerAnalysis(env, "c", fetchSequence([json({ state: "busy" })]))).toBe(false);
    expect(await triggerAnalysis(env, "c", fetchSequence([new Response("not a completion")]))).toBe(
      false,
    );
  });
  it("posts call_id to the coaching-analyze bridge with the worker secret", async () => {
    const f = fetchSequence([json({ ok: true })]);
    expect(await triggerAnalysis({ ...env, COACHING_WORKER_SECRET: "shared" }, "call-1", f)).toBe(
      true,
    );
    const [url, init] = requestOf(f, 0);
    expect(url).toBe("https://proj.supabase.co/functions/v1/coaching-analyze");
    expect(JSON.parse(init.body as string)).toEqual({ call_id: "call-1" });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer shared");
    expect((init.headers as Record<string, string>).apikey).toBeUndefined();
  });

  it("distinguishes a rejected invocation from an unknown transport result", async () => {
    expect(
      await triggerAnalysis(env, "c", fetchSequence([new Response("x", { status: 500 })])),
    ).toBe(false);
    const throwing = vi.fn(async () => {
      throw new Error("network");
    }) as unknown as typeof fetch;
    expect(await triggerAnalysis(env, "c", throwing)).toBe("waiting");
  });
});

describe("OpenAI recording bridge", () => {
  it("sends only the call and queue lease and requires a durable receipt", async () => {
    const send = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ saved: true }),
    );
    await expect(
      requestTranscript({ ...env, COACHING_WORKER_SECRET: "worker" }, "c", "d", send),
    ).resolves.toBeNull();
    expect(send).toHaveBeenCalledWith(
      "https://proj.supabase.co/functions/v1/coaching-transcribe",
      expect.objectContaining({
        body: JSON.stringify({ call_id: "c", delivery: "d" }),
        headers: { Authorization: "Bearer worker", "Content-Type": "application/json" },
        redirect: "manual",
      }),
    );
  });
  it("distinguishes retryable failures from a verified recording error", async () => {
    await expect(
      requestTranscript(env, "c", "d", async () => Response.json({ error: "Use TXT" })),
    ).resolves.toBe("Use TXT");
    for (const result of [
      Response.json({ retry: true }),
      Response.redirect("https://other.invalid"),
      new Response("private", { status: 503 }),
      Response.json({}),
    ]) {
      await expect(requestTranscript(env, "c", "d", async () => result)).rejects.toThrow(
        "Transcription interrupted",
      );
    }
  });
});
