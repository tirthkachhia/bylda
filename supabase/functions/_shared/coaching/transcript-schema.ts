// Shared recording transcript contract.
export const TRANSCRIPT_SCHEMA_VERSION = 1 as const;

export const TONE_LABELS = [
  "unknown",
  "neutral",
  "warm",
  "enthusiastic",
  "curious",
  "hesitant",
  "skeptical",
  "frustrated",
  "dismissive",
  "rushed",
  "confused",
] as const;
export type ToneLabel = (typeof TONE_LABELS)[number];

export const SPEAKERS = ["rep", "customer", "unknown"] as const;
export type Speaker = (typeof SPEAKERS)[number];

export const AUDIO_QUALITIES = ["good", "fair", "poor"] as const;
export type AudioQuality = (typeof AUDIO_QUALITIES)[number];

export type StructuredTurn = {
  speaker: Speaker;
  /** "MM:SS" or "H:MM:SS". Parsed to seconds downstream. */
  start: string;
  end: string;
  /** Verbatim words only. */
  text: string;
  tone: { label: ToneLabel; note: string };
  /** True when both parties speak at once during this turn. */
  overlap: boolean;
};

export type StructuredTranscript = {
  schema_version: typeof TRANSCRIPT_SCHEMA_VERSION;
  language: string;
  audio_quality: AudioQuality;
  /** Why each voice was assigned its role, so a wrong assignment can be audited. */
  speakers: Array<{ role: "rep" | "customer"; evidence: string }>;
  turns: StructuredTurn[];
};
