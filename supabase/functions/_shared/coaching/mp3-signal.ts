import { MPEGDecoder } from "npm:mpg123-decoder@1.0.3";
import { maxShortSeconds, speechSignal } from "./audio-check.ts";

export async function shortSignal(audio: Blob, ext: string) {
  if (ext !== "mp3" || audio.size > 1_500_000 || audio.size < 4000) return;
  const decoder = new MPEGDecoder();
  try {
    await decoder.ready;
    const bytes = new Uint8Array(await audio.arrayBuffer());
    const pieces: Float32Array[] = [];
    let size = 0,
      rate = 0;
    for (let i = 0; i < bytes.length; i += 32768) {
      const r = decoder.decode(bytes.subarray(i, i + 32768));
      if (r.errors.length) return;
      if (!r.samplesDecoded) continue;
      if (rate && rate !== r.sampleRate) return;
      rate = r.sampleRate;
      if (!rate || rate > 48000 || (size += r.samplesDecoded) > maxShortSeconds * rate) return;
      const [left, right] = r.channelData;
      if (!left || right?.some((x, k) => x !== left[k])) return;
      pieces.push(left);
    }
    const pcm = new Float32Array(size);
    let offset = 0;
    for (const p of pieces) {
      pcm.set(p, offset);
      offset += p.length;
    }
    return speechSignal(pcm, rate);
  } catch {
    return;
  } finally {
    decoder.free();
  }
}
