// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
  audioCost,
  transcribeOpenAI,
  maxAudioBytes,
} from "../../../supabase/functions/_shared/coaching/openai-audio";
import { reviewModel } from "../../../supabase/functions/_shared/pal/coaching-responses";
const file = new Blob(["synthetic"], { type: "audio/mpeg" });
const segments = [
  { speaker: "A", text: "Who is this?", start: 0, end: 1.6 },
  { speaker: "B", text: "This is Alex.", start: 1.7, end: 2.2 },
  { speaker: "B", text: "I sell software.", start: 2.3, end: 3.5 },
  { speaker: "C", text: "Hello.", start: 3.25, end: 4.6 },
];
const usage = {
  input_tokens: 101,
  output_tokens: 10,
  input_token_details: { audio_tokens: 100, text_tokens: 1 },
};
function setup(roles: Record<string, unknown> = { rep: 1, customer: 0 }, speech = segments) {
  const meter = vi.fn(async () => {});
  const send = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    expect(init?.redirect).toBe("error");
    if (url === "https://api.openai.com/v1/audio/transcriptions") {
      const form = init?.body as FormData;
      expect(form.get("model")).toBe("gpt-4o-transcribe-diarize");
      expect(form.get("chunking_strategy")).toBe("auto");
      expect(form.get("response_format")).toBe("diarized_json");
      expect((form.get("file") as File).name).toBe("recording.mp3");
      return Response.json({ segments: speech, usage });
    }
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(JSON.parse(String(init?.body)).store).toBe(false);
    return Response.json({
      model: reviewModel,
      usage,
      status: "completed",
      output: [
        { type: "function_call", name: "identify_voices", arguments: JSON.stringify(roles) },
      ],
    });
  });
  return { meter, send, run: () => transcribeOpenAI(file, "mp3", "test", meter, send) };
}
it("retains the original words, timestamps and unknown speakers when the buyer speaks first", async () => {
  const { run, meter } = setup({ rep: 1, customer: 0, text: "invented" });
  const saved = await run();
  expect(saved.transcript_text).toBe(
    "Customer: Who is this?\nRep: This is Alex. I sell software.\nUnknown: Hello.",
  );
  expect(saved.structured_turns[1]).toMatchObject({
    start_s: 1.7,
    end_s: 3.5,
    tone: { label: "unknown" },
  });
  expect(saved.speaker_segments[2].overlap).toBe(true);
  expect(meter).toHaveBeenCalledTimes(2);
  expect(audioCost(usage)).toBeCloseTo(0.0007025, 8);
  expect(audioCost({ ...usage, input_tokens: 0 })).toBeNull();
});
it.each([
  { rep: -1, customer: 0 },
  { rep: 0, customer: 0 },
  { rep: 4, customer: 0 },
  { rep: "A", customer: 1 },
])("rejects ungrounded roles %o", async (roles) => {
  await expect(setup(roles).run()).rejects.toThrow("speakers");
});
it("rejects ambiguous single-speaker audio without asking for a role guess", async () => {
  const { run, send } = setup(undefined, segments.slice(0, 1));
  await expect(run()).rejects.toThrow("speakers");
  expect(send).toHaveBeenCalledTimes(1);
});
it("has no fallback provider and never echoes upstream response text", async () => {
  const send = vi.fn(async () => new Response("private credentials", { status: 401 }));
  await expect(transcribeOpenAI(file, "mp3", "key", vi.fn(), send)).rejects.toThrow(
    /^Transcription credentials need administrator attention. The recording is saved.$/,
  );
  expect(send).toHaveBeenCalledTimes(1);
});
it("does not truncate a recording above the provider limit", async () => {
  const send = vi.fn();
  await expect(
    transcribeOpenAI({ size: maxAudioBytes + 1 } as Blob, "mp3", "key", vi.fn(), send),
  ).rejects.toThrow("25 MB");
  expect(send).not.toHaveBeenCalled();
});
it("resumes after a role provider failure without paying twice or publishing partial speech", async () => {
  const { send, meter } = setup();
  let stored:
    | import("../../../supabase/functions/_shared/coaching/openai-audio").SpeechResult
    | undefined;
  const checkpoint = {
    load: async () => stored,
    save: vi.fn(async (data) => {
      stored = structuredClone(data);
    }),
  };
  const outage: typeof fetch = async (url, init) =>
    String(url).endsWith("/responses") ? new Response(null, { status: 503 }) : send(url, init);
  await expect(
    transcribeOpenAI(file, "mp3", "test", meter, outage, undefined, checkpoint),
  ).rejects.toThrow();
  expect(checkpoint.save).toHaveBeenCalledTimes(1);
  expect(stored?.turns).toHaveLength(3);
  const result = await transcribeOpenAI(file, "mp3", "test", meter, send, undefined, checkpoint);
  expect(result.structured_turns.map((t) => t.speaker)).toEqual(["customer", "rep", "unknown"]);
  expect(result.structured_meta.usage).toEqual(usage);
  expect(checkpoint.save).toHaveBeenCalledTimes(1);
  expect(send.mock.calls.filter(([url]) => String(url).endsWith("/transcriptions"))).toHaveLength(
    1,
  );
});
it("stops before billing if a paid checkpoint cannot be read", async () => {
  const { send, meter } = setup();
  const checkpoint = {
    load: async () => {
      throw new Error("unavailable");
    },
    save: vi.fn(),
  };
  await expect(
    transcribeOpenAI(file, "mp3", "test", meter, send, undefined, checkpoint),
  ).rejects.toThrow("unavailable");
  expect(send).not.toHaveBeenCalled();
  expect(meter).not.toHaveBeenCalled();
});
