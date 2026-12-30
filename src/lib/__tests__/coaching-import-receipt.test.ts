// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { importRecording } from "../coaching/import-one";
import { importCall } from "../../../supabase/functions/_shared/import-call";

const id = "00000000-0000-4000-8000-000000000001";
const org = "00000000-0000-4000-8000-000000000002";
const rep = "00000000-0000-4000-8000-000000000003";
const user = "00000000-0000-4000-8000-000000000004";
const audio = org + "/" + user + "/" + id + ".mp3";
const input = {
  file: new File(["synthetic"], "call.mp3"),
  organizationId: org,
  userId: user,
  repId: rep,
  importId: id,
};
const request = {
  organization_id: org,
  import_id: id,
  rep_id: rep,
  audio_path: audio,
  consent: true,
};
type Metadata = Record<string, unknown>;
afterEach(() => vi.unstubAllGlobals());

// Simulate PostgREST snapshots, including conditional writes against current state.
function setup(initial?: Metadata, saved = false) {
  const db = {
    row: initial ? ({ ...initial, audio_path: audio } as Metadata) : null,
    inserts: 0,
    writes: 0,
  };
  const client = {
    storage: { from: () => ({ createSignedUrl: () => ({ data: { signedUrl: "offline" } }) }) },
    from(table: string) {
      const filters: Record<string, string> = {};
      let change: Metadata | undefined;
      const q = {
        eq(key: string, value: string) {
          filters[key] = value;
          return q;
        },
        select: () => q,
        limit: () => q,
        insert({ metadata }: { metadata: Metadata }) {
          if (table !== "calls" || db.row) throw Error("duplicate insert");
          db.inserts++;
          db.row = structuredClone(metadata);
          return { error: null };
        },
        update({ metadata }: { metadata: Metadata }) {
          change = metadata;
          return q;
        },
        async maybeSingle() {
          if (table === "call_transcripts") return { data: saved ? { id } : null };
          if (table !== "calls") return { data: { id } };
          if (change) {
            expect(filters).toMatchObject({ id, user_id: user, organization_id: org });
            if (filters.metadata !== JSON.stringify(db.row)) return { data: null };
            db.row = structuredClone(change);
            db.writes++;
            return { data: { id } };
          }
          return {
            data: db.row
              ? {
                  id,
                  organization_id: org,
                  user_id: user,
                  rep_id: rep,
                  metadata: structuredClone(db.row),
                }
              : null,
          };
        },
      };
      return q;
    },
  };
  vi.stubGlobal("Deno", {
    env: {
      get: (name: string) => (name === "COACHING_WORKER_URL" ? "https://mock.invalid" : "test"),
    },
  });
  const enqueue = vi.fn(async () => Response.json({ queued: 1 }));
  vi.stubGlobal("fetch", enqueue);
  const send = (body: Record<string, unknown> = request) =>
    importCall(client as never, { id: user }, body);
  const upload = vi.fn(async () => ({ error: null }));
  const invoke = vi.fn(async (name: string, body: Record<string, unknown>) => {
    if (name !== "import-call") return { data: { ok: true }, error: null };
    const res = await send(body);
    return { data: await res.json(), error: res.ok ? null : new Error("import") };
  });
  return { db, enqueue, send, deps: { upload, invoke } };
}

it("returns the existing receipt after a lost browser response without a second upload or queue item", async () => {
  const { db, deps, enqueue } = setup();
  const invoke = deps.invoke.getMockImplementation()!;
  deps.invoke.mockImplementationOnce(async (name, body) => {
    await invoke(name, body);
    return { data: null, error: new Error("lost browser response") };
  });
  const attempt = { ...input, audioUploaded: false };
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
  ).rejects.toThrow();
  await expect(importRecording(attempt, deps)).resolves.toEqual({ callId: id, status: "queued" });
  expect(db.inserts).toBe(1);
  expect(db.row?.coaching_updated_at).toBeTruthy();
  expect(db.row).not.toHaveProperty("coaching_enqueue_id");
  expect(deps.upload).toHaveBeenCalledTimes(1);
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(enqueue).toHaveBeenCalledWith(
    "https://mock.invalid/enqueue",
    expect.objectContaining({
      body: JSON.stringify({
        items: [
          {
            call_id: id,
            organization_id: org,
            user_id: user,
            audio_path: audio,
            content_type: "audio/mpeg",
          },
        ],
      }),
    }),
  );
});

it.each(["transcribing", "transcribed", "scoring", "analyzing", "analyzed"])(
  "keeps a %s call on its original job",
  async (stage) => {
    const { db, deps, enqueue } = setup(
      { coaching_stage: stage, coaching_updated_at: new Date().toISOString() },
      stage !== "transcribing",
    );
    const { status } = await importRecording({ ...input, audioUploaded: true }, deps);
    expect(status).toBe(
      stage === "analyzed" ? "analyzed" : stage === "transcribing" ? "queued" : "queued_analysis",
    );
    expect(deps.invoke).toHaveBeenCalledTimes(1);
    expect(enqueue).not.toHaveBeenCalled();
    expect(db.writes).toBe(0);
  },
);

it.each([false, true])(
  "a late queue response cannot roll back worker progress (accepted=%s)",
  async (accepted) => {
    const { db, send, enqueue } = setup();
    enqueue.mockImplementationOnce(async () => {
      db.row = { ...db.row, coaching_stage: "transcribing", worker_field: "preserved" };
      if (!accepted) throw Error("timeout");
      return Response.json({ queued: 1 });
    });
    expect((await send()).status).toBe(accepted ? 200 : 502);
    expect(db.row).toMatchObject({ coaching_stage: "transcribing", worker_field: "preserved" });
    expect((await send()).status).toBe(200);
    expect(enqueue).toHaveBeenCalledTimes(1);
  },
);

it("saves a recoverable failure on missing receipt and admits one concurrent retry", async () => {
  const { db, send, enqueue } = setup();
  enqueue.mockResolvedValueOnce(Response.json({ queued: 0 }));
  expect((await send()).status).toBe(502);
  expect(db.row).toMatchObject({ coaching_stage: "failed" });
  expect(db.row).not.toHaveProperty("coaching_enqueue_id");
  const results = await Promise.all([send(), send()]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(db.row).toMatchObject({ coaching_stage: "queued", coaching_error: null });
  expect(enqueue).toHaveBeenCalledTimes(2);
  expect(db.inserts).toBe(1);
});

it("distinguishes an interrupted dispatch from acknowledged work, then allows explicit recovery", async () => {
  const { send, enqueue, db } = setup({
    coaching_stage: "queued",
    coaching_updated_at: new Date().toISOString(),
    coaching_enqueue_id: "pending",
  });
  expect((await send()).status).toBe(409);
  expect(enqueue).not.toHaveBeenCalled();
  db.row!.coaching_updated_at = new Date(Date.now() - 65000).toISOString();
  expect((await send()).status).toBe(200);
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(db.row).not.toHaveProperty("coaching_enqueue_id");
});

it("reuses a saved transcript after a failed analysis", async () => {
  const { deps, enqueue } = setup({ coaching_stage: "analysis_failed" }, true);
  await expect(importRecording({ ...input, audioUploaded: true }, deps)).resolves.toMatchObject({
    status: "queued_analysis",
  });
  expect(deps.invoke).toHaveBeenLastCalledWith("coaching-rescore", {
    call_id: id,
    mode: "analyze",
  });
  expect(enqueue).not.toHaveBeenCalled();
  expect(deps.upload).not.toHaveBeenCalled();
});

it("rejects a different recording or a changed rep on retry", async () => {
  const { db, send, enqueue } = setup({ coaching_stage: "failed" });
  expect((await send({ ...request, audio_path: audio.replace("mp3", "wav") })).status).toBe(409);
  expect((await send({ ...request, rep_id: user })).status).toBe(409);
  expect(enqueue).not.toHaveBeenCalled();
  expect(db.writes).toBe(0);
});

it("keeps an empty import response retryable instead of treating it as saved", async () => {
  const { deps } = setup();
  deps.invoke.mockResolvedValueOnce({ data: null, error: null });
  await expect(importRecording(input, deps)).rejects.toThrow("not confirmed");
  expect(deps.invoke).toHaveBeenCalledTimes(1);
});

it("allows an explicit retry when the worker heartbeat has gone stale", async () => {
  const { send, enqueue } = setup({
    coaching_stage: "transcribing",
    coaching_updated_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
  });
  expect((await send()).status).toBe(200);
  expect(enqueue).toHaveBeenCalledTimes(1);
});

it("does not restart a completed call when the transcript is no longer visible", async () => {
  const { deps, enqueue, db } = setup({ coaching_stage: "analyzed" });
  await expect(importRecording({ ...input, audioUploaded: true }, deps)).resolves.toMatchObject({
    status: "analyzed",
  });
  expect(enqueue).not.toHaveBeenCalled();
  expect(db.writes).toBe(0);
});

it("never sends audio to another service if the OpenAI queue is offline", async () => {
  const { send, enqueue, db } = setup();
  vi.stubGlobal("Deno", {
    env: { get: (name: string) => (name.startsWith("COACHING_WORKER_") ? undefined : "legacy") },
  });
  const result = await send();
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({
    transcript_available: false,
    transcription_status: "not_configured",
  });
  expect(db.inserts).toBe(1);
  expect(enqueue).not.toHaveBeenCalled();
});

it("returns the reviewed screening receipt without reprocessing the saved recording", async () => {
  const { db, send, enqueue } = setup({
    coaching_stage: "failed",
    audio_review: "automated_screening_no_buyer",
  });
  expect(await (await send()).json()).toMatchObject({
    call_id: id,
    already_imported: true,
    transcript_available: false,
    coaching_stage: "screened",
  });
  expect(enqueue).not.toHaveBeenCalled();
  expect(db.writes).toBe(0);
});
