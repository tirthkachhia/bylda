// A speech-only check on short mono recordings. Never infer a sales role from
// pitch. Only corroborate independent role labels, falling back when unclear.
// The transient frame measurements never leave this invocation.
export type Frame = { t: number; f: number };
export type Signal = { duration: number; frames: Frame[] };
export const maxShortSeconds = 55;
const percentile = (xs: number[], q: number) =>
  xs.slice().sort((a, b) => a - b)[Math.floor(xs.length * q)];
export function speechSignal(pcm: Float32Array, rate: number): Signal | undefined {
  const duration = pcm.length / rate;
  if (
    !Number.isFinite(rate) ||
    rate < 8000 ||
    rate > 48000 ||
    duration < 8 ||
    duration > maxShortSeconds
  )
    return;
  const stride = Math.max(1, Math.floor(rate / 6000)),
    fs = rate / stride,
    win = Math.round(0.04 * fs),
    samples = new Float32Array(Math.floor(pcm.length / stride));
  for (let i = 0; i < samples.length; i++) {
    let v = 0;
    for (let k = 0; k < stride; k++) v += pcm[i * stride + k];
    samples[i] = v / stride;
  }
  const frames: Frame[] = [];
  const hop = Math.round(fs * 0.02);
  for (let i = 0; i + win < samples.length; i += hop) {
    let energy = 0;
    for (let k = i; k < i + win; k++) energy += samples[k] * samples[k];
    if (energy < win * 0.00008) continue;
    // Normalized autocorrelation. Slightly prefer a short lag to its multiples.
    let best = 0,
      lag = 0;
    for (let j = Math.floor(fs / 335); j <= Math.ceil(fs / 75); j++) {
      let xx = 0,
        yy = 0,
        xy = 0;
      for (let k = i; k < i + win - j; k++) {
        const x = samples[k],
          y = samples[k + j];
        xx += x * x;
        yy += y * y;
        xy += x * y;
      }
      const score = xy / Math.sqrt(xx * yy + 1e-16) - (0.05 * j) / (fs / 75);
      if (score > best) {
        best = score;
        lag = j;
      }
    }
    if (best > 0.68) frames.push({ t: (i + win / 2) / fs, f: Math.round(fs / lag) });
  }
  // Screen out sparse or acoustically indistinct calls before any paid request.
  const bands: number[] = [];
  for (let t = 0; t < duration; t += 0.8) {
    const values = frames.filter((x) => x.t >= t && x.t < t + 0.8).map((x) => x.f);
    if (values.length >= 10) bands.push(percentile(values, 0.5));
  }
  if (bands.length < 8 || percentile(bands, 0.8) < 1.33 * percentile(bands, 0.2)) return;
  return { duration, frames };
}
export type TimedSpeech = { start: number; end: number; text: string };
export function reliableSegments(input: unknown, signal: Signal): input is TimedSpeech[] {
  if (!Array.isArray(input) || input.length < 4 || input.length > 60) return false;
  let end = 0;
  for (const s of input) {
    if (
      !s ||
      ![s.start, s.end, s.avg_logprob, s.no_speech_prob, s.compression_ratio].every(
        Number.isFinite,
      ) ||
      s.start < end ||
      s.end <= s.start ||
      s.start - end > 3 ||
      s.end - s.start > 10 ||
      s.end > signal.duration + 0.35 ||
      s.avg_logprob < -0.8 ||
      s.no_speech_prob > 0.2 ||
      s.compression_ratio > 2.4 ||
      typeof s.text !== "string" ||
      !s.text.trim() ||
      s.text.length > 300
    )
      return false;
    end = s.end;
  }
  return (
    signal.duration - end < 2 &&
    !signal.frames.some((x) => x.t > end + 0.35 || x.t < input[0].start - 0.35)
  );
}
// Provide an anonymous grouping hint only for substantial voiced segments.
// Uncertain snippets must be placed by context and checked again at turn level.
export function groupingHints(segments: TimedSpeech[], signal: Signal) {
  const freq = segments.map((s) =>
    signal.frames.filter((f) => f.t >= s.start && f.t < s.end).map((f) => f.f),
  );
  const mids = freq.filter((a) => a.length >= 25).map((a) => percentile(a, 0.5));
  const low = percentile(mids, 0.2),
    high = percentile(mids, 0.8);
  if (!low || high < low * 1.32) return;
  const boundary = Math.sqrt(low * high);
  return freq.map((a) => {
    if (a.length < 24) return "?";
    const m = percentile(a, 0.5);
    return m > boundary * 1.06 ? "A" : m < boundary * 0.94 ? "B" : "?";
  });
}
export function corroborate(segments: TimedSpeech[], labels: unknown, signal: Signal) {
  if (typeof labels !== "string" || labels.length !== segments.length || !/^[RC]+$/.test(labels))
    return;
  const turns: (TimedSpeech & { speaker: string })[] = [];
  for (let i = 0; i < segments.length; i++) {
    const { start, end, text } = segments[i],
      speaker = labels[i],
      last = turns.at(-1);
    if (last && speaker === last.speaker && start - last.end < 2) {
      last.end = end;
      last.text += " " + text.trim();
    } else turns.push({ speaker, start, end, text: text.trim() });
  }
  const samples = turns.map((s) =>
    signal.frames.filter((f) => f.t >= s.start && f.t < s.end).map((f) => f.f),
  );
  if (samples.some((a) => a.length < 10)) return;
  const medians = samples.map((a) => percentile(a, 0.5));
  const groups = ["R", "C"].map((label) => medians.filter((_, i) => turns[i].speaker === label));
  if (groups.some((a) => a.length < 2)) return;
  const centers = groups.map((a) => percentile(a, 0.5));
  const [low, high] = centers.slice().sort((a, b) => a - b);
  if (high < low * 1.32) return;
  for (let i = 0; i < turns.length; i++) {
    const expected = centers[turns[i].speaker === "R" ? 0 : 1];
    const boundary = Math.sqrt(low * high);
    if (expected === high ? medians[i] <= boundary * 1.03 : medians[i] >= boundary * 0.97) return;
    // Reject sustained conflicting speech within one label, including a missed speaker change.
    const a = samples[i];
    for (let j = 0; j + 32 <= a.length; j += 16) {
      const m = percentile(a.slice(j, j + 32), 0.5);
      if (expected === high ? m < boundary * 0.9 : m > boundary * 1.1) return;
    }
  }
  return turns;
}
