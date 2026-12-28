// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
  speechSignal,
  corroborate,
  groupingHints,
} from "../../../supabase/functions/_shared/coaching/audio-check";
import {
  transcribeOpenAI,
  type Receipt,
} from "../../../supabase/functions/_shared/coaching/openai-audio";
import { reviewModel } from "../../../supabase/functions/_shared/pal/coaching-responses";
const signal = {
  duration: 12,
  frames: Array.from({ length: 600 }, (_, i) => ({
    t: i * 0.02,
    f: Math.floor(i / 150) % 2 === 0 ? 110 : 180,
  })),
};
const text = [
  "Who is calling?",
  "We sell scheduling tools.",
  "Please call me on Friday.",
  "I will call you on Friday.",
];
const segments = text.map((text, i) => ({
  start: i * 3,
  end: i * 3 + 3,
  text,
  avg_logprob: -0.2,
  no_speech_prob: 0.01,
  compression_ratio: 1.5,
}));
const data = {
  language: "english",
  usage: { type: "duration", seconds: 12 },
  segments,
  words: segments.map(({ text, start, end }) => ({ word: text, start, end })),
  text: text.join(" "),
};
const usage = {
  input_tokens: 100,
  output_tokens: 20,
  input_token_details: { audio_tokens: 90, text_tokens: 10 },
};
const roles = { s1: "C", s2: "R", s3: "C", s4: "R" };
async function run(d: unknown = data, assignment: unknown = roles) {
  const receipts: Receipt[] = [];
  const requests: string[] = [];
  const send = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
    expect(init?.redirect).toBe("error");
    if (url === "https://api.openai.com/v1/audio/transcriptions") {
      const form = init?.body as FormData;
      const model = String(form.get("model"));
      requests.push(model);
      if (model === "whisper-1") return Response.json(d);
      return Response.json({
        usage,
        segments: segments.map((s, i) => ({ ...s, speaker: String(i % 2) })),
      });
    }
    expect(url).toBe("https://api.openai.com/v1/responses");
    const body = JSON.parse(String(init?.body));
    expect(body.store).toBe(false);
    const name = body.tools[0].name;
    requests.push(name);
    const output = name === "label_speech" ? assignment : { rep: 1, customer: 0 };
    return Response.json({
      model: reviewModel,
      usage,
      status: "completed",
      output: [{ type: "function_call", name, arguments: JSON.stringify(output) }],
    });
  });
  const result = await transcribeOpenAI(
    new Blob(["clip"]),
    "mp3",
    "stub",
    async (r) => {
      receipts.push(r);
    },
    send,
    signal,
  );
  return { result, receipts, requests };
}
it("preserves every word, role and time for short verified calls and bills provider seconds", async () => {
  const { result, requests, receipts } = await run();
  expect(requests).toEqual(["whisper-1", "label_speech"]);
  expect(result.structured_turns.map((t) => [t.speaker, t.start_s, t.text])).toEqual(
    text.map((x, i) => [i % 2 ? "rep" : "customer", 3 * i, x]),
  );
  expect(receipts[0].actualCostUsd).toBeCloseTo(0.0012, 9);
  expect(receipts[0].billedSeconds).toBe(12);
  expect(receipts).toHaveLength(2);
});
it.each([
  { ...data, text: "partial" },
  { ...data, language: "french" },
  { ...data, usage: null },
  { ...data, usage: { type: "duration", seconds: 1 } },
  { ...data, segments: segments.slice(1) },
  { ...data, segments: segments.map((s) => ({ ...s, avg_logprob: -1 })) },
  { ...data, segments: segments.map((s) => ({ ...s, no_speech_prob: 0.9 })) },
  { ...data, words: data.words.slice(0, -1) },
  { ...data, words: [{ word: data.text, start: 3, end: 12 }] },
])("rejects missing evidence or poor alignment before role inference %#", async (d) => {
  const { result, requests, receipts } = await run(d);
  expect(result.structured_meta.model).toBe("gpt-4o-transcribe-diarize");
  expect(requests).toEqual(["whisper-1", "gpt-4o-transcribe-diarize", "identify_voices"]);
  expect(receipts).toHaveLength(3);
});
it.each([
  { ...roles, s1: "X" },
  { s1: "R" },
  { ...roles, s2: "C", s3: "R" },
  { ...roles, s2: "R and C" },
])("uses original speaker recognition if the roles do not match %#", async (x) => {
  const { requests, receipts } = await run(data, x);
  expect(requests).toEqual([
    "whisper-1",
    "label_speech",
    "gpt-4o-transcribe-diarize",
    "identify_voices",
  ]);
  expect(receipts).toHaveLength(4);
});
it("meters the rejected role response before recovery", async () => {
  const { receipts } = await run(data, "bad");
  expect(receipts[1].status).toBe("failed");
  expect(receipts[1].actualCostUsd).toBeGreaterThan(0);
});
it("does not label speech based on pitch alone or store frequency features", async () => {
  expect(corroborate(segments, "XXXX", signal)).toBeUndefined();
  const flat = { ...signal, frames: signal.frames.map((x) => ({ ...x, f: 118 })) };
  expect(groupingHints(segments, flat)).toBeUndefined();
  expect(corroborate(segments, "RCRC", flat)).toBeUndefined();
  const mixed = {
    ...signal,
    frames: signal.frames.map((x, i) => (i > 30 && i < 90 ? { ...x, f: 188 } : x)),
  };
  expect(corroborate(segments, "CRCR", mixed)).toBeUndefined();
  const { result } = await run();
  expect(JSON.stringify(result)).not.toMatch(/frames|pitch|frequency/);
});
it("excludes silence, indistinct voices and long recordings before the cheap request", () => {
  expect(speechSignal(new Float32Array(160000), 16000)).toBeUndefined();
  expect(speechSignal(new Float32Array(16000 * 56), 16000)).toBeUndefined();
  const tone = Float32Array.from(
    { length: 80000 },
    (_, i) => 0.3 * Math.sin((i * 2 * Math.PI * 100) / 8000),
  );
  expect(speechSignal(tone, 8000)).toBeUndefined();
});
