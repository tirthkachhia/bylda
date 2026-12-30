// Narrow support for the dual-channel PCM format in the saved uploads.
// Never assign roles from channel position. Preserve original sample offsets.
const rate = 8000,
  frame = 320;
export type Slice = { from: number; to: number; offset: number };
export type Track = {
  file: Blob;
  seconds: number;
  slices: Slice[];
  energy: number[];
  gate: number;
};
function riff(n: number) {
  const bytes = new Uint8Array(44),
    v = new DataView(bytes.buffer);
  const tag = (i: number, s: string) => bytes.set(new TextEncoder().encode(s), i);
  tag(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  tag(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, n * 2, true);
  return bytes;
}
function compact(samples: Int16Array, energy: number[], gate: number): Track {
  const slices: Slice[] = [];
  // Leave 480 ms of context on each edge. No amplitude changes or resampling.
  for (let i = 0; i < energy.length; i++) {
    if (energy[i] < gate) continue;
    const from = Math.max(0, (i - 12) * frame),
      to = Math.min(samples.length, (i + 13) * frame);
    const last = slices.at(-1);
    if (last && last.to >= from) last.to = to;
    else slices.push({ from, to, offset: 0 });
  }
  let n = 0;
  for (const s of slices) {
    s.offset = n;
    n += s.to - s.from;
  }
  const pcm = new Int16Array(n);
  for (const s of slices) pcm.set(samples.subarray(s.from, s.to), s.offset);
  return {
    file: new Blob([riff(n), pcm.buffer], { type: "audio/wav" }),
    slices,
    seconds: n / rate,
    energy,
    gate,
  };
}
export function splitStereo(buffer: ArrayBuffer) {
  if (buffer.byteLength < 44 || buffer.byteLength > 25e6 || (buffer.byteLength - 44) % 4) return;
  const view = new DataView(buffer);
  const tag = (n: number) => view.getUint32(n, false),
    u16 = (n: number) => view.getUint16(n, true),
    u32 = (n: number) => view.getUint32(n, true);
  if (
    tag(0) !== 0x52494646 ||
    tag(8) !== 0x57415645 ||
    tag(12) !== 0x666d7420 ||
    tag(36) !== 0x64617461 ||
    u32(4) !== buffer.byteLength - 8 ||
    u32(16) !== 16 ||
    u16(20) !== 1 ||
    u16(22) !== 2 ||
    u32(24) !== rate ||
    u32(28) !== rate * 4 ||
    u16(32) !== 4 ||
    u16(34) !== 16 ||
    u32(40) !== buffer.byteLength - 44
  )
    return;
  const n = u32(40) / 4,
    a = new Int16Array(n),
    b = new Int16Array(n);
  const left: number[] = [],
    right: number[] = [];
  for (let i = 0; i < n; i += frame) {
    let l = 0,
      r = 0;
    for (let j = i; j < Math.min(i + frame, n); j++) {
      const x = (a[j] = view.getInt16(44 + 4 * j, true)),
        y = (b[j] = view.getInt16(46 + 4 * j, true));
      l += x * x;
      r += y * y;
    }
    left.push(Math.sqrt(l / frame));
    right.push(Math.sqrt(r / frame));
  }
  const threshold = (e: number[]) =>
    Math.max(50, Math.min(150, [...e].sort((a, b) => a - b)[Math.floor(e.length * 0.15)] * 6));
  const lt = threshold(left),
    rt = threshold(right);
  let one = 0,
    two = 0,
    both = 0;
  for (let i = 0; i < left.length; i++) {
    if (left[i] >= lt) one++;
    if (right[i] >= rt) two++;
    if (left[i] >= lt && right[i] >= rt) both++;
  }
  if (Math.min(one, two) < 30 || both > Math.min(one, two) * 0.35) return;
  return [compact(a, left, lt), compact(b, right, rt)];
}
export function originalTime(track: Track, time: number, end = false) {
  const t = Math.min(Math.max(0, time), track.seconds) * rate;
  for (const s of track.slices) {
    const edge = s.offset + s.to - s.from;
    if (t < edge || (end && t === edge)) return (s.from + t - s.offset) / rate;
  }
  return track.slices.at(-1)!.to / rate;
}
type Word = { word: string; start: number; end: number };
type Segment = { avg_logprob: number; compression_ratio: number; no_speech_prob: number };
export type TimedChannel = {
  language: string;
  words: Word[];
  segments: Segment[];
  text: string;
  usage: { type: string; seconds: number };
};
const clean = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export function channelWords(track: Track, response: TimedChannel, speaker: string) {
  const { usage, words, text, segments, language } = response;
  if (
    language !== "english" ||
    usage?.type !== "duration" ||
    !Number.isSafeInteger(usage.seconds) ||
    Math.abs(usage.seconds - track.seconds) > 1.1 ||
    !Array.isArray(words) ||
    words.length < 2 ||
    !Array.isArray(segments) ||
    !segments.length ||
    typeof text !== "string" ||
    words.some((w) => !w || typeof w.word !== "string") ||
    clean(text) !== clean(words.map((w) => w.word).join(""))
  )
    throw new Error("incomplete");
  if (
    segments.some(
      (s) =>
        !Number.isFinite(s.avg_logprob) ||
        s.avg_logprob < -0.8 ||
        s.compression_ratio > 2.4 ||
        (s.no_speech_prob > 0.7 && s.avg_logprob < -0.5),
    )
  )
    throw new Error("confidence");
  const speech = new Uint8Array(track.energy.length);
  const aligned = [];
  let previous = 0,
    offset = 0;
  for (const w of words) {
    if (
      !Number.isFinite(w.start) ||
      !Number.isFinite(w.end) ||
      w.start < 0 ||
      w.end < w.start ||
      w.start < previous - 0.03 ||
      w.end > track.seconds + 0.15 ||
      w.end - w.start > 2.5
    )
      throw new Error("timing");
    previous = w.end;
    // A timestamp can straddle a removed pause. Keep the word on the
    // side with acoustic evidence, never turn a gap into an eight-second word.
    const fromSample = w.start * rate,
      toSample = w.end * rate;
    let start = originalTime(track, w.start),
      end = Math.max(start, originalTime(track, w.end, true));
    if (end - start > w.end - w.start + 0.01) {
      const candidates = track.slices
        .flatMap((s) => {
          const a = Math.max(fromSample - s.offset + s.from, s.from);
          const b = Math.min(toSample - s.offset + s.from, s.to);
          if (b <= a) return [];
          const score = track.energy
            .slice(Math.floor(a / frame), Math.ceil(b / frame))
            .filter((x) => x >= track.gate).length;
          return [{ a, b, score }];
        })
        .sort((a, b) => b.score - a.score);
      if (!candidates[0]?.score || candidates[0].score < 2 * (candidates[1]?.score ?? 0))
        throw new Error("ambiguous boundary");
      start = candidates[0].a / rate;
      end = candidates[0].b / rate;
    }
    if (end - start > 2.8) throw new Error("gap");
    const a = Math.max(0, Math.floor((start - 0.45) / 0.04)),
      b = Math.min(speech.length, Math.ceil((end + 0.45) / 0.04));
    if (!track.energy.slice(a, b).some((e) => e >= track.gate)) throw new Error("silence");
    speech.fill(1, a, b);
    const n = clean(w.word).length;
    if (!n) continue;
    let used = 0;
    const from = offset;
    while (offset < text.length && used < n) used += clean(text[offset++]).length;
    while (offset < text.length && !clean(text[offset])) offset++;
    const token = text.slice(from, offset).trim();
    if (clean(token) !== clean(w.word)) throw new Error("word");
    aligned.push({ text: token, speaker, start, end });
  }
  // Reject dropped speech even when a word list otherwise looks valid.
  let lost = 0,
    active = 0,
    run = 0;
  for (let i = 0; i < speech.length; i++) {
    if (track.energy[i] < track.gate) continue;
    active++;
    if (!speech[i]) {
      lost++;
      if (++run > 28) throw new Error("missing");
    } else run = 0;
  }
  if (lost > active * 0.1 || !aligned.length) throw new Error("coverage");
  return aligned;
}
export function mergeChannels(channels: ReturnType<typeof channelWords>[]) {
  if (channels.length !== 2 || channels.some((v) => !v.length)) throw new Error("channels");
  const turns: ReturnType<typeof channelWords> = [];
  for (const w of channels.flat().sort((a, b) => a.start - b.start || a.end - b.end)) {
    const last = turns.at(-1);
    if (last && last.speaker === w.speaker && w.start - last.end < 1.6) {
      last.end = Math.max(last.end, w.end);
      last.text += " " + w.text;
    } else turns.push({ ...w });
  }
  return turns;
}
