// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
  mp3Parts,
  transcriptionWindows,
  mergeParts,
  transcribeLongMp3,
} from "../../../supabase/functions/_shared/coaching/long-mp3";
import { transcribeOpenAI } from "../../../supabase/functions/_shared/coaching/openai-audio";

function sample(count: number) {
  const frames = Array.from({ length: count }, (_, i) => {
    const frame = new Uint8Array(626 + (i % 2));
    frame.set([255, 251, 176 + 2 * (i % 2), 100]);
    return frame;
  });
  return new Blob([new Uint8Array([73, 68, 51, 4, 0, 0, 0, 0, 0, 2, 11, 22]), ...frames]);
}
it("splits legacy recordings on MP3 frames and accounts for padding and ID3 metadata", async () => {
  const audio = sample(3600);
  const parts = await mp3Parts(audio, 800000);
  expect(parts).toHaveLength(3);
  expect(parts[1].offset).toBeCloseTo((1200 * 1152) / 44100);
  expect(parts[2].offset + parts[2].duration).toBeCloseTo((3600 * 1152) / 44100);
  const joined = new Blob(parts.map((p) => p.blob));
  expect(
    Buffer.from(await joined.arrayBuffer()).equals(
      Buffer.from(await audio.slice(12).arrayBuffer()),
    ),
  ).toBe(true);
});
it("fails closed on a truncated or invalid MP3 without contacting a provider", async () => {
  await expect(mp3Parts(sample(4).slice(0, -10))).rejects.toThrow("split");
  await expect(mp3Parts(new Blob(["invalid"]))).rejects.toThrow("split");
  expect(await transcriptionWindows(sample(4))).toBeUndefined();
  expect(await transcriptionWindows(new Blob(["nonstandard"]))).toBeUndefined();
  await expect(transcriptionWindows(new Blob([new Uint8Array(25_000_001)]))).rejects.toThrow(
    "split",
  );
});
it("windows long compressed MP3s by duration and reuses durable windows", async () => {
  const audio = sample(10000);
  expect(audio.size).toBeLessThan(25_000_000);
  const parts = await transcriptionWindows(audio);
  expect(parts).toHaveLength(2);
  const row = {
    structured_meta: {},
    structured_turns: [{ index: 0, start_s: 0, end_s: 1, speaker: "rep", text: "Hello" }],
  } as Awaited<ReturnType<typeof transcribeOpenAI>>;
  const send = vi.fn();
  const cache = {
    rows: new Map([
      [1, row],
      [0, row],
    ]),
    save: vi.fn(),
  };
  const result = await transcribeLongMp3(parts!, "key", vi.fn(), send, cache);
  expect(result.structured_turns[1].start_s).toBeCloseTo((5000 * 1152) / 44100);
  expect(send).not.toHaveBeenCalled();
  expect(cache.save).not.toHaveBeenCalled();
});
it("indexes and offsets every turn on the original timeline without changing words or speaker roles", () => {
  const row = {
    structured_meta: {},
    structured_turns: [
      { index: 0, start_s: 0.25, end_s: 1.5, speaker: "customer", text: "What is the price?" },
      { index: 1, start_s: 2, end_s: 4, speaker: "rep", text: "Which package?" },
    ],
  } as Awaited<ReturnType<typeof transcribeOpenAI>>;
  const result = mergeParts([
    { offset: 0, duration: 900, row },
    { offset: 900, duration: 900, row },
  ]);
  expect(result.structured_turns[2]).toMatchObject({
    index: 2,
    start: "15:00.250",
    start_s: 900.25,
    text: "What is the price?",
  });
  expect(result.speaker_segments[3]).toMatchObject({ speaker: "Rep", end: 904 });
  expect(result.transcript_text.split("\n")).toHaveLength(4);
  expect(() => mergeParts([{ offset: 0, duration: 1, row }])).toThrow("split");
});
