// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { importRecording, queueRecordings, type ImportDeps } from "../coaching/import-one";

const input = {
  file: new File(["audio"], "call.mp3"),
  organizationId: "org-1",
  userId: "user-1",
  repId: "rep-1",
};

function makeDeps(overrides: Partial<ImportDeps> = {}): ImportDeps {
  return {
    upload: vi.fn(async () => ({ error: null })),
    invoke: vi.fn(async (name: string) =>
      name === "import-call"
        ? { data: { call_id: "x", transcript_available: true }, error: null }
        : { data: { ok: true }, error: null },
    ),
    ...overrides,
  };
}

function transcript(text = "Rep: Hello", name = "call.txt") {
  return new File([text], name);
}

describe("bulk recording recovery", () => {
  it.each([true, false])(
    "retries only the unfinished selection after an interruption (committed=%s)",
    async (committed) => {
      const records = new Set<unknown>();
      let requests = 0;
      const deps = makeDeps({
        invoke: async (name, body) => {
          if (name === "import-call") {
            const interrupt = ++requests === 2;
            if (!interrupt || committed) records.add(body.import_id);
            if (interrupt) return { error: new Error("lost receipt"), data: null };
          }
          return {
            error: null,
            data: name === "import-call" ? { transcript_available: true } : { ok: true },
          };
        },
      });
      const batch = await queueRecordings(
        [],
        [transcript("first", "first.txt"), transcript(), new File(["bad"], "bad.bmp")],
      );
      expect(batch.map((item) => item.status)).toEqual(["queued", "queued", "failed"]);
      const first = await importRecording({ ...input, ...batch[0] }, deps);
      expect(first.status).toBe("queued_analysis");
      batch[0].status = "queued_analysis";
      await expect(importRecording({ ...input, ...batch[1] }, deps)).rejects.toThrow(
        "Import failed",
      );
      batch[1].status = "failed";
      const retry = await queueRecordings(batch, [transcript()]);
      expect(retry.map((item) => item.status)).toEqual(["queued_analysis", "queued", "failed"]);
      expect(retry[1].importId).toBe(batch[1].importId);
      await importRecording({ ...input, ...retry[1] }, deps);
      expect(records).toEqual(new Set([first.callId, batch[1].importId]));
      expect(requests).toBe(3);
      retry[1].status = "queued_analysis";
      const separate = await queueRecordings(retry, [transcript()]);
      expect(separate[3].importId).not.toBe(retry[1].importId);
      await importRecording({ ...input, ...separate[3] }, deps);
      expect(records.size).toBe(3);
    },
  );

  it("keeps intentional duplicates and same-size edits separate from failed selections", async () => {
    const batch = await queueRecordings([], [transcript(), transcript()]);
    expect(batch[0].importId).not.toBe(batch[1].importId);
    batch[0].status = "failed";
    const edited = await queueRecordings(batch, [transcript("Rep: Hallo")]);
    expect(edited).toHaveLength(3);
    expect(edited[2].importId).not.toBe(batch[0].importId);
    const fresh = await queueRecordings([], [transcript()]);
    expect(fresh[0].importId).not.toBe(batch[0].importId);
  });

  it("reuses the confirmed audio object and call ID when only the import receipt is lost", async () => {
    const deps = makeDeps();
    vi.mocked(deps.invoke).mockResolvedValueOnce({ data: null, error: new Error("lost receipt") });
    const attempt = { ...input, importId: crypto.randomUUID(), audioUploaded: false };
    await expect(
      importRecording(
        {
          ...attempt,
          onAudioUploaded: () => {
            attempt.audioUploaded = true;
          },
        },
        deps,
      ),
    ).rejects.toThrow("Import failed");
    expect((await importRecording(attempt, deps)).callId).toBe(attempt.importId);
    expect(deps.upload).toHaveBeenCalledTimes(1);
    const calls = vi.mocked(deps.invoke).mock.calls;
    expect(calls[1]).toEqual(calls[0]);
  });
});

describe("importRecording", () => {
  it("rejects unreadable text before assigning a retry id and warns about missing speaker labels", async () => {
    const queue = await queueRecordings(
      [],
      [
        transcript("   "),
        transcript("x".repeat(100001)),
        transcript("\u0000invalid"),
        transcript("\ufffd"),
        transcript("Unlabeled line"),
        transcript("Rep: A\nBuyer: B"),
        transcript("Agent: A\nCustomer: B"),
      ],
    );
    for (const item of queue.slice(0, 4)) {
      expect(item.status).toBe("failed");
      expect(item.importId).toBeUndefined();
    }
    expect(queue[4].speakerHint).toContain("speakers");
    expect(queue[5].speakerHint).toBeUndefined();
    expect(queue[6].speakerHint).toBeUndefined();
  });
  it.each([null, {}, { ok: false }])(
    "distinguishes a saved call from an unconfirmed analysis response (%j)",
    async (data) => {
      const deps = makeDeps();
      vi.mocked(deps.invoke)
        .mockResolvedValueOnce({ data: { transcript_available: true }, error: null })
        .mockResolvedValueOnce({ data, error: null });
      const onCallSaved = vi.fn();
      await expect(
        importRecording({ ...input, file: transcript(), importId: "original", onCallSaved }, deps),
      ).rejects.toThrow("Call saved");
      expect(onCallSaved).toHaveBeenCalledWith("original");
      expect(deps.upload).not.toHaveBeenCalled();
    },
  );
  it("uploads and imports, then durably queues analysis without claiming it is already complete", async () => {
    const deps = makeDeps();
    const result = await importRecording(input, deps);
    expect(result.status).toBe("queued_analysis");
    expect(deps.upload).toHaveBeenCalledTimes(1);
    const names = vi.mocked(deps.invoke).mock.calls.map(([name]) => name);
    expect(names).toEqual(["import-call", "coaching-rescore"]);
    expect(deps.invoke).toHaveBeenLastCalledWith("coaching-rescore", {
      call_id: result.callId,
      mode: "analyze",
    });
  });

  it("sends rep_id and consent with the import and builds the storage path", async () => {
    const deps = makeDeps();
    const result = await importRecording(input, deps);
    const [path, , contentType] = vi.mocked(deps.upload).mock.calls[0];
    expect(path).toBe(`org-1/user-1/${result.callId}.mp3`);
    expect(contentType).toBe("audio/mpeg");
    const [, body] = vi.mocked(deps.invoke).mock.calls[0];
    expect(body).toMatchObject({
      organization_id: "org-1",
      import_id: result.callId,
      audio_path: path,
      content_type: "audio/mpeg",
      consent: true,
      rep_id: "rep-1",
    });
  });

  it("returns queued without analyzing when the worker took the recording", async () => {
    const deps = makeDeps({
      invoke: vi.fn(async () => ({
        data: { call_id: "x", transcript_available: false, coaching_stage: "queued" },
        error: null,
      })),
    });
    const result = await importRecording(input, deps);
    expect(result.status).toBe("queued");
    expect(deps.invoke).toHaveBeenCalledTimes(1);
  });

  it("skips analysis when no transcript is available", async () => {
    const deps = makeDeps({
      invoke: vi.fn(async () => ({ data: { transcript_available: false }, error: null })),
    });
    const result = await importRecording(input, deps);
    expect(result.status).toBe("saved_no_transcript");
    expect(deps.invoke).toHaveBeenCalledTimes(1);
  });

  it("throws on an upload failure before calling any function", async () => {
    const deps = makeDeps({ upload: vi.fn(async () => ({ error: { message: "quota" } })) });
    await expect(importRecording(input, deps)).rejects.toThrow("quota");
    expect(deps.invoke).not.toHaveBeenCalled();
  });

  it("ignores an 'already exists' upload error and continues", async () => {
    const deps = makeDeps({
      upload: vi.fn(async () => ({ error: { message: "The resource already exists" } })),
    });
    await expect(importRecording(input, deps)).resolves.toMatchObject({
      status: "queued_analysis",
    });
  });

  it("surfaces the import-call error message", async () => {
    const deps = makeDeps({
      invoke: vi.fn(async () => ({
        data: { error: "Rep not found in this workspace" },
        error: null,
      })),
    });
    await expect(importRecording(input, deps)).rejects.toThrow("Rep not found in this workspace");
  });
  it("imports a supplied TXT transcript without uploading it to audio storage", async () => {
    const deps = makeDeps();
    const text = "Rep: What matters?\nBuyer: Safe rollout.";
    const file = new File([text], "call.txt");
    Object.defineProperty(file, "text", { value: async () => text });
    await expect(importRecording({ ...input, file }, deps)).resolves.toMatchObject({
      status: "queued_analysis",
    });
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.invoke).toHaveBeenNthCalledWith(
      1,
      "import-call",
      expect.objectContaining({ transcript: text, consent: true, rep_id: "rep-1" }),
    );
    expect(vi.mocked(deps.invoke).mock.calls[0][1]).not.toHaveProperty("audio_path");
  });
  it("rejects oversized supplied transcripts before any request", async () => {
    const deps = makeDeps();
    const file = new File(["a"], "call.txt");
    Object.defineProperty(file, "text", { value: async () => "a".repeat(100001) });
    await expect(importRecording({ ...input, file }, deps)).rejects.toThrow("100,000 characters");
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.invoke).not.toHaveBeenCalled();
  });
});

it("confirms a missing network receipt using the same import and audio object", async () => {
  const deps = makeDeps();
  const invoke = vi
    .fn()
    .mockResolvedValueOnce({ error: { name: "FunctionsFetchError" } })
    .mockResolvedValueOnce({ data: { coaching_stage: "queued" } });
  await expect(importRecording(input, { ...deps, invoke })).resolves.toMatchObject({
    status: "queued",
  });
  expect(invoke.mock.calls[1]).toEqual(invoke.mock.calls[0]);
  expect(deps.upload).toHaveBeenCalledOnce();
});

it("reuses the compressed audio after an interrupted upload receipt", async () => {
  const deps = makeDeps({
    invoke: vi.fn(async () => ({ data: { coaching_stage: "queued" }, error: null })),
  });
  const file = new File(["audio"], "big.wav");
  Object.defineProperty(file, "size", { value: 26_000_000 });
  await importRecording({ ...input, importId: "same", file, audioUploaded: true }, deps);
  expect(deps.upload).not.toHaveBeenCalled();
  expect(deps.invoke).toHaveBeenCalledWith(
    "import-call",
    expect.objectContaining({
      audio_path: "org-1/user-1/same.mp3",
      recording_name: "big.wav",
      content_type: "audio/mpeg",
    }),
  );
});

it("encodes the whole recording as a bounded mono MP3", async () => {
  const { compressCall } = await import("../coaching/compress-call");
  const samples = Float32Array.from({ length: 32000 }, (_, i) => Math.sin(i * 0.15) * 0.5);
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData() {
        return {
          duration: 2,
          length: samples.length,
          sampleRate: 16000,
          numberOfChannels: 2,
          getChannelData: () => samples,
        };
      }
    },
  );
  try {
    const output = await compressCall(input.file);
    expect(output.type).toBe("audio/mpeg");
    expect(output.size).toBeGreaterThan(11_000);
    expect(output.size).toBeLessThan(14_000);
    expect(new Uint8Array(await output.arrayBuffer())[0]).toBe(255);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("skips byte-identical live batch selections even if renamed, while retaining same-size edits", async () => {
  const skipped = vi.fn();
  const first = new File(["abc"], "one.mp3");
  const items = await queueRecordings(
    [],
    [first, new File(["abc"], "two.mp3"), new File(["abd"], "one.mp3")],
    skipped,
  );
  expect(items.map((item) => item.status)).toEqual(["queued", "queued"]);
  expect(skipped).toHaveBeenCalledWith("two.mp3");
  items[0].status = "queued_transcription";
  items[1].status = "failed";
  items[1].assignedRepId = "original";
  items[1].attempted = true;
  const appended = await queueRecordings(items, [first, new File(["abd"], "one.mp3")], skipped);
  expect(appended).toHaveLength(2);
  expect(appended[1]).toMatchObject({
    status: "queued",
    importId: items[1].importId,
    assignedRepId: "original",
    attempted: true,
  });
  expect(skipped).toHaveBeenCalledTimes(2);
});
