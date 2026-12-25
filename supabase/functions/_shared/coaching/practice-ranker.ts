import { practiceWeights } from "./practice-weights.ts";

const stop = new Set(
  "i it is this do you we my your that a the and or to can for in are have there um uh so yeah right now just what of on they guys was be would".split(
    " ",
  ),
);
const { labels, weights } = practiceWeights;
const coefficients: Readonly<Record<string, readonly number[]>> = weights;

// One score per question, never per caller. Unknown vocabulary carries zero weight.
// These are selection hints, not calibrated probabilities or grades.
export function classifyQuestion(text: string) {
  const words = (text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !stop.has(w));
  const features = new Set([...words, ...words.slice(1).map((w, i) => words[i] + " " + w)]);
  const scores = labels.map(() => 0 as number);
  for (const key of features) {
    if (!Object.hasOwn(coefficients, key)) continue;
    coefficients[key].forEach((weight, i) => (scores[i] += weight / 100));
  }
  const peak = Math.max(...scores);
  const score = 1 / scores.reduce((sum, s) => sum + Math.exp(s - peak), 0);
  return { kind: labels[scores.indexOf(peak)], score };
}

export function bestQuestion(text: string) {
  const questions = text.match(/[^.!?？]+[?？]/g) ?? [];
  return questions
    .map((q) => {
      const { kind, score } = classifyQuestion(q);
      const rank = kind === "admin" ? -score : kind === "general" ? 0 : score;
      return { kind, score, rank, text: q.trim() };
    })
    .sort((a, b) => b.rank - a.rank)[0];
}
