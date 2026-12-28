import { Mp3Encoder } from "@breezystack/lamejs";

// Decode at voice bandwidth and encode every sample. The storage path is
// deterministic so a lost import receipt never causes a second conversion.
export async function compressCall(file: File): Promise<File> {
  const message =
    "Could not compress this recording. Choose an MP3 under 25 MB or a TXT transcript.";
  try {
    const rate = 16000;
    const audio = await new OfflineAudioContext(1, 1, rate).decodeAudioData(
      await file.arrayBuffer(),
    );
    const bitrate = [48, 40, 32, 24, 16].find((kbps) => audio.duration * kbps * 125 < 24_900_000);
    if (!bitrate || !audio.length || audio.sampleRate !== rate) throw new Error(message);
    const encoder = new Mp3Encoder(1, rate, bitrate);
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
      audio.getChannelData(i),
    );
    const parts: BlobPart[] = [];
    const block = 1152 * 16;
    for (let from = 0; from < audio.length; from += block) {
      const pcm = new Int16Array(Math.min(block, audio.length - from));
      for (let i = 0; i < pcm.length; i++) {
        let sum = 0;
        for (const channel of channels) sum += channel[from + i];
        pcm[i] = Math.round(32767 * Math.min(1, Math.max(-1, sum / channels.length)));
      }
      parts.push(new Uint8Array(encoder.encodeBuffer(pcm)));
      if (from % (block * 8) === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    parts.push(new Uint8Array(encoder.flush()));
    const output = new File(parts, "recording.mp3", {
      type: "audio/mpeg",
      lastModified: file.lastModified,
    });
    if (!output.size || output.size > 25_000_000) throw new Error(message);
    return output;
  } catch {
    throw new Error(message);
  }
}
