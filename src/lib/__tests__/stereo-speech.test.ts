// @vitest-environment node
import { expect, it } from "vitest";
import {
  channelWords,
  mergeChannels,
  originalTime,
  splitStereo,
} from "../../../supabase/functions/_shared/coaching/stereo";
function sample(mirror = false) {
  const n = 8000 * 8;
  const b = Buffer.alloc(44 + n * 4);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    const first = i < 8000 || (i >= 32000 && i < 40000);
    b.writeInt16LE(first ? 400 : 0, 44 + i * 4);
    b.writeInt16LE((mirror ? first : !first) ? 400 : 0, 46 + i * 4);
  }
  return b.buffer as ArrayBuffer;
}
it("rejects dual mono, broken headers and one-sided calls before any model usage", () => {
  expect(splitStereo(sample(true))).toBeUndefined();
  expect(splitStereo(sample().slice(0, -4))).toBeUndefined();
  const b = sample();
  new Uint8Array(b).fill(0, 44);
  expect(splitStereo(b)).toBeUndefined();
});
it("restores sample time across silence, preserves punctuation and abstains on unreliable output", () => {
  const [left] = splitStereo(sample())!;
  expect(left.slices.length).toBe(2);
  expect(originalTime(left, 1.48, true)).toBeCloseTo(1.48);
  expect(originalTime(left, 1.48)).toBeCloseTo(3.52);
  const payload = {
    usage: { type: "duration", seconds: 4 },
    language: "english",
    segments: [{ avg_logprob: -0.2, compression_ratio: 1, no_speech_prob: 0.01 }],
    words: [
      { word: "Hello", start: 0, end: 1 },
      { word: "Tuesday", start: 1.96, end: 2.96 },
    ],
    text: "Hello. Tuesday?",
  };
  const words = channelWords(left, payload, "0");
  expect(words[1]).toMatchObject({ start: 4, end: 5, text: "Tuesday?" });
  expect(
    mergeChannels([words, [{ start: 2, end: 3, speaker: "1", text: "When?" }]]).map((t) => t.text),
  ).toEqual(["Hello.", "When?", "Tuesday?"]);
  expect(() => channelWords(left, { ...payload, text: "Invented" }, "0")).toThrow();
  expect(() =>
    channelWords(
      left,
      { ...payload, segments: [{ ...payload.segments[0], avg_logprob: -1 }] },
      "0",
    ),
  ).toThrow();
});

it("resumes a saved channel and rejects bad timing without publishing or logging any speech", async () => {
  const { transcribeStereo } =
    await import("../../../supabase/functions/_shared/coaching/stereo-speech");
  const receipts: unknown[] = [];
  let count = 0;
  const request: typeof fetch = async (url) => {
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    count++;
    return Response.json({
      usage: { type: "duration", seconds: 7 },
      language: "english",
      segments: [{ avg_logprob: -0.2, compression_ratio: 1, no_speech_prob: 0.01 }],
      words: [
        { word: "private", start: 1, end: 2 },
        { word: "speech", start: 2, end: 99 },
      ],
      text: "private speech",
    });
  };
  await expect(
    transcribeStereo(
      new Blob([sample()]),
      "test",
      async (r) => {
        receipts.push(r);
      },
      request,
      (i) => ({
        load: async () =>
          i === 0 ? { turns: [{ speaker: "0", text: "private", start: 0, end: 1 }] } : undefined,
        save: async () => {
          throw Error("unexpected checkpoint");
        },
      }),
    ),
  ).rejects.toThrow("quality");
  expect(count).toEqual(1);
  expect(receipts).toMatchObject([{ status: "failed", channelReason: "timing", billedSeconds: 7 }]);
  expect(JSON.stringify(receipts)).not.toContain("private");
});
