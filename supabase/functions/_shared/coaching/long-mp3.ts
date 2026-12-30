import {
  type SpeechCheckpoint,
  maxAudioBytes,
  RecordingError,
  transcribeOpenAI,
} from "./openai-audio.ts";
import { flattenTranscript, toSpeakerSegments } from "./transcript-flatten.ts";

// Older uploads predate browser compression. Cut only between MPEG Layer III
// frames, retaining sample time even when the stream changes bitrate.
export const recordingLimit = 96_000_000;
const unsupported =
  "Could not split this MP3 safely. Use a compressed recording or a TXT transcript.";
const rates = [44100, 48000, 32000];
const mpeg1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const mpeg2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

export async function mp3Parts(audio: Blob, byteLimit = 22_000_000, secondLimit = 240) {
  if (!audio.size || audio.size > recordingLimit) throw new RecordingError(unsupported);
  const head = new Uint8Array(await audio.slice(0, 10).arrayBuffer());
  const starts: number[] = [];
  let at = 0,
    step = 0;
  if (head[0] === 73 && head[1] === 68 && head[2] === 51) {
    if (head.length < 10 || head.slice(6).some((v) => v >= 128))
      throw new RecordingError(unsupported);
    at = 10 + head.slice(6).reduce((n, v) => n * 128 + v, 0);
  }
  const first = at;
  while (at < audio.size) {
    const base = at;
    const data = new Uint8Array(await audio.slice(base, base + 1024 * 1024).arrayBuffer());
    while (at - base + 4 <= data.length) {
      const i = at - base;
      if (audio.size - at === 128 && data[i] === 84 && data[i + 1] === 65 && data[i + 2] === 71)
        break;
      const v = (data[i + 1] >> 3) & 3;
      const kbps = (v === 3 ? mpeg1 : mpeg2)[data[i + 2] >> 4];
      const rate = rates[(data[i + 2] >> 2) & 3] / (v === 3 ? 1 : v === 2 ? 2 : 4);
      if (data[i] !== 255 || (data[i + 1] & 230) !== 226 || v === 1 || !kbps || !rate)
        throw new RecordingError(unsupported);
      const samples = v === 3 ? 1152 : 576;
      if (step && step !== samples / rate) throw new RecordingError(unsupported);
      step = samples / rate;
      starts.push(at);
      at += Math.floor((samples * 125 * kbps) / rate) + ((data[i + 2] >> 1) & 1);
      if (at > audio.size || step * starts.length > 18 * secondLimit)
        throw new RecordingError(unsupported);
    }
    if (at === base) {
      if (data.length === 128 && data[0] === 84 && data[1] === 65 && data[2] === 71) break;
      throw new RecordingError(unsupported);
    }
  }
  if (!starts.length) throw new RecordingError(unsupported);
  const frames = starts.length;
  starts.push(at);
  const count = Math.max(
    Math.ceil((at - first) / byteLimit),
    Math.ceil((frames * step) / secondLimit),
  );
  if (count > 18) throw new RecordingError(unsupported);
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * frames) / count),
      to = Math.floor(((i + 1) * frames) / count);
    const blob = audio.slice(starts[from], starts[to], "audio/mpeg");
    if (!blob.size || blob.size > maxAudioBytes) throw new RecordingError(unsupported);
    return { blob, offset: from * step, duration: (to - from) * step };
  });
}

// Browser compression can make an hour-long call smaller than 25 MB.
// Keep the single-request path for short or nonstandard provider-compatible MP3s.
export async function transcriptionWindows(audio: Blob) {
  try {
    const parts = await mp3Parts(audio);
    return parts.length > 1 ? parts : undefined;
  } catch (error) {
    if (error instanceof RecordingError && audio.size <= maxAudioBytes) return;
    throw error;
  }
}

function timestamp(seconds: number) {
  const ms = Math.round(seconds * 1000);
  return (
    String(Math.floor(ms / 60000)).padStart(2, "0") +
    ":" +
    ((ms % 60000) / 1000).toFixed(3).padStart(6, "0")
  );
}
export type Transcript = Awaited<ReturnType<typeof transcribeOpenAI>>;
export function mergeParts(parts: { offset: number; duration: number; row: Transcript }[]) {
  const turns = parts
    .flatMap(({ offset, duration, row }) =>
      row.structured_turns.map((t) => {
        if (t.start_s == null || t.end_s == null || t.end_s > duration + 2)
          throw new RecordingError(unsupported);
        const start_s = Math.round((offset + t.start_s) * 1000) / 1000;
        const end_s = Math.round((offset + t.end_s) * 1000) / 1000;
        return { ...t, start_s, end_s, start: timestamp(start_s), end: timestamp(end_s) };
      }),
    )
    .map((turn, index) => ({ ...turn, index }));
  return {
    transcript_text: flattenTranscript(turns),
    speaker_segments: toSpeakerSegments(turns),
    structured_turns: turns,
    structured_meta: {
      ...parts[0].row.structured_meta,
      usage: parts.map((p) => p.row.structured_meta.usage),
      windows: parts.map(({ offset, duration }) => ({ offset, duration })),
      partial: false,
    },
  };
}

// Each window resolves its own speaker labels. Never join raw A/B labels
// across requests or publish a partial transcript if a window failed.
export async function transcribeLongMp3(
  parts: Awaited<ReturnType<typeof mp3Parts>>,
  key: string,
  meter: Parameters<typeof transcribeOpenAI>[3],
  send: typeof fetch = fetch,
  cache?: {
    rows: Map<number, Transcript>;
    speech?: (index: number) => SpeechCheckpoint | undefined;
    save: (index: number, row: Transcript) => Promise<void>;
  },
) {
  const rows = cache?.rows ?? new Map<number, Transcript>();
  const missing = parts.map((_, i) => i).filter((i) => !rows.has(i));
  // Limit concurrent requests and return control to the queue between
  // batches. A retry resumes the original offsets and never pays for saved work.
  const batch = missing.slice(0, cache ? 1 : 6);
  const results = await Promise.allSettled(
    batch.map(async (i) => {
      const row = await transcribeOpenAI(
        parts[i].blob,
        "mp3",
        key,
        meter,
        send,
        undefined,
        cache?.speech?.(i),
      );
      if (cache) await cache.save(i, row);
      rows.set(i, row);
    }),
  );
  for (const result of results) if (result.status === "rejected") throw result.reason;
  if (missing.length > batch.length) throw new Error("Continue transcribing remaining windows");
  return mergeParts(
    parts.map(({ offset, duration }, i) => ({ offset, duration, row: rows.get(i)! })),
  );
}
