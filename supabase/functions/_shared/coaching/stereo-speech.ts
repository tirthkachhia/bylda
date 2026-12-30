import { identifySpeakers, type Receipt, type SpeechCheckpoint } from "./openai-audio.ts";
import {
  splitStereo,
  channelWords,
  mergeChannels,
  type Track,
  type TimedChannel,
} from "./stereo.ts";
import { timedModel } from "./timed-audio.ts";
export class DeferStereo extends Error {}
async function channel(
  track: Track,
  i: number,
  key: string,
  meter: (r: Receipt) => Promise<void>,
  send: typeof fetch,
  cache: SpeechCheckpoint,
) {
  const prior = await cache.load();
  if (prior) return prior;
  const body = new FormData();
  body.set("file", track.file, "recording.wav");
  body.set("model", timedModel);
  body.set("temperature", "0");
  body.set("response_format", "verbose_json");
  body.append("timestamp_granularities[]", "segment");
  body.append("timestamp_granularities[]", "word");
  const start = Date.now();
  let billed: number | undefined,
    channelReason: string | undefined,
    ok = false;
  try {
    const response = await send("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: "Bearer " + key },
      redirect: "error",
      body,
      signal: AbortSignal.timeout(85000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("Stereo request unavailable");
    }
    const data: TimedChannel = await response.json();
    if (
      data?.usage?.type === "duration" &&
      Number.isSafeInteger(data.usage.seconds) &&
      data.usage.seconds > 0
    )
      billed = data.usage.seconds;
    let turns;
    try {
      turns = channelWords(track, data, String(i));
      const normalized = turns.map((w) => w.text.toLowerCase().replace(/[^a-z0-9]/g, ""));
      const phrases = new Set<string>();
      for (let j = 0; j + 8 <= normalized.length; j++) {
        const phrase = normalized.slice(j, j + 8).join(" ");
        if (phrases.has(phrase)) throw new Error("repetition");
        phrases.add(phrase);
      }
    } catch (e) {
      // Never write raw model output, provider errors, or transcript text.
      channelReason =
        e instanceof Error &&
        /^(?:incomplete|confidence|timing|ambiguous boundary|gap|silence|word|missing|coverage|repetition)$/.test(
          e.message,
        )
          ? e.message.replace(" ", "_")
          : "invalid";
      throw new DeferStereo("quality");
    }
    const result = { turns, usage: { seconds: billed } };
    await cache.save(result);
    ok = true;
    return result;
  } finally {
    await meter({
      model: timedModel,
      billedSeconds: billed,
      channelReason,
      tokensIn: null,
      tokensOut: null,
      actualCostUsd: billed ? billed * 0.0001 : null,
      durationMs: Date.now() - start,
      status: ok ? "succeeded" : "failed",
    });
  }
}
export async function transcribeStereo(
  audio: Blob,
  key: string,
  meter: (r: Receipt) => Promise<void>,
  send: typeof fetch,
  checkpoint: (i: number) => SpeechCheckpoint | undefined,
) {
  const tracks = splitStereo(await audio.arrayBuffer());
  if (!tracks) throw new DeferStereo("format");
  const rows = [];
  for (const [i, t] of tracks.entries()) {
    const cache = checkpoint(i);
    if (!cache) throw new DeferStereo("version");
    rows.push(await channel(t, i, key, meter, send, cache));
  }
  const turns = mergeChannels(rows.map((r) => r.turns));
  if (turns.length < 4) throw new DeferStereo("short");
  // Connected calls may include multiple people on one line. Avoid treating
  // a switchboard or a recording service as the buyer.
  if (
    /please hold|one moment please|who.s calling|transfer you|connect you|after the (beep|tone)|leave (a|your) message|name and reason for calling|not available right now/i.test(
      turns.map((t) => t.text).join(" "),
    )
  )
    throw new DeferStereo("handoff");
  const output = await identifySpeakers(
    turns,
    timedModel,
    rows.map((r) => r.usage),
    key,
    meter,
    send,
  );
  return {
    ...output,
    structured_meta: { ...output.structured_meta, channel_method: "stereo-pcm-v1" },
  };
}
