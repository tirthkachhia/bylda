import type { Evidence } from "./behavior-intelligence.ts";
import type { AskSource } from "./ask-evidence.ts";

type Rep = { id: string; name: string };
const normalized = (text: string) =>
  text.normalize("NFKC").toLowerCase().replaceAll("’", "'").trim().replace(/\s+/gu, " ");

// Only resolve the subject of a rep question. A name in a buyer's quote or
// an objection must never select a different representative's archive.
export function askSubject(question: string) {
  const q = normalized(question).replace(/[?!.]+$/, "");
  const aboutOpening =
    /\b(?:(?:answer|open|begin|start|pick up) (?:(?:his|her|their|my|our|the|those|these|that|this|a) )?(?:phone|calls?|conversations?)|greet (?:the |his |her |their )?(?:caller|customer|buyer|prospect)s?|(?:call )?(?:openings?|openers?|opening lines?|greetings?))$/.test(
      q,
    );
  const subject =
    q.match(
      /^(?:how(?: well)?|what|when|where|why) (?:did|does|do|is|was|should|could|can) ([\p{L}'-]+(?: [\p{L}'-]+){0,3}?) (?:improve|answer|open|begin|start|pick up|greet|respond|say|handle|address|ask|react|introduce|close|deal|perform|do|follow up|pitch|explain|discuss|qualify|overcome|manage)\b/u,
    )?.[1] ??
    q.match(
      /^(?:(?:show|give|tell)(?: me)?(?: about)?|what (?:are|were|was)|summarize|review|analyze|compare) ([\p{L}'-]+(?: [\p{L}'-]+){0,3}?)'s (?:call|opening|greeting|opener|performance|objection|conversation|pitch|response|follow-up)/u,
    )?.[1];
  const self =
    subject === "i" ||
    (aboutOpening && /\bmy (?:calls?|openings?|greetings?)$/.test(q) && !subject);
  const generic =
    /^(?:i|we|he|she|they|you|(?:the |my |our |this |that )?(?:rep|representative|agent|seller|caller|buyer|prospect|client|lead|contact|manager|person|other person|customer|team|reps|agents|sales rep|sales team)|everyone|people|anyone)$/;
  const name =
    subject && !generic.test(subject) && !/^(?:the|that|this|my|our|a|an|your) /.test(subject)
      ? subject
      : undefined;
  // Only a plain descriptive request can be answered by direct extraction.
  // Evaluation, time restrictions, comparisons and advice still use PAL.
  const descriptive =
    aboutOpening &&
    !/\b(?:buyer|customer|caller|prospect|lead|client) (?:open|answer|greet|start|pick up|begin)\b/.test(
      q,
    ) &&
    (/^how (?:did|does|do) .+? (?:answer|open|begin|start|pick up|greet) /.test(q) ||
      /^(?:show(?: me)?|what (?:are|were|was)) (?:[\p{L}'-]+ ){1,4}(?:call )?(?:openings?|opening lines?|greetings?|openers?)$/u.test(
        q,
      )) &&
    !/\b(?:and|compare|versus|vs|should|well|better|today|yesterday|last|first|before|after|why|improve|rate)\b/.test(
      q,
    );
  return { name, self, aboutOpening, descriptive };
}

// A follow-up about the same openings must use the same retained calls.
// A fresh named subject or explicit team question always starts a new search.
export function followsOpenings(
  question: string,
  previous?: { question: string; citations: unknown },
) {
  if (
    !previous ||
    !Array.isArray(previous.citations) ||
    !previous.citations.length ||
    !askSubject(previous.question).descriptive
  )
    return false;
  const subject = askSubject(question);
  const q = normalized(question);
  return (
    !subject.name &&
    !subject.self &&
    !/\b(?:team|everyone|other|compare|versus|all reps)\b/.test(q) &&
    /\b(?:he|his|she|her|they|their|them|those|these|that opening|that greeting|instead|differently)\b/.test(
      q,
    )
  );
}

export function matchAskRep(name: string, reps: Rep[], selected?: string) {
  const matches = reps.filter((rep) => {
    const full = normalized(rep.name);
    return full === name || (!name.includes(" ") && full.split(" ")[0] === name);
  });
  const chosen = matches.find((r) => r.id === selected);
  if (chosen) return { rep: chosen };
  if (selected)
    return {
      message:
        "That name doesn’t match the selected representative. Check the name or change the Calls filter.",
    };
  if (matches.length > 1)
    return {
      message:
        "More than one representative matches that name. Use their full name or select a representative in Calls.",
    };
  if (!matches.length)
    return {
      message:
        "I couldn’t match that name to a representative you can view. Check the spelling or select a representative in Calls.",
    };
  return { rep: matches[0] };
}

// Use the first identifiable rep line near the beginning. Never promote a
// later turn to the opening because it happens to contain a greeting.
export function firstRepLine(turns: Evidence[]) {
  const line = turns.slice(0, 4).find((t) => t.speaker === "rep" && t.text.trim());
  if (
    !line ||
    !Number.isSafeInteger(line.turn_id) ||
    line.turn_id < 0 ||
    line.turn_id > 3 ||
    (line.start_s != null &&
      (!Number.isFinite(line.start_s) || line.start_s < 0 || line.start_s > 30)) ||
    !/\p{L}/u.test(line.text) ||
    /^\s*\[[^\]]+\]\s*$/.test(line.text) ||
    /\b(?:leave (?:your |a )?message|after the (?:tone|beep)|voice ?mailbox)\b/i.test(line.text)
  )
    return;
  return line;
}

const hello =
  /^(?:(?:uh|um|well|oh|yeah|yes)\b[\s,.!-]*)?(?:hi|hey|hello|good (?:morning|afternoon|evening)|thanks? for calling|thank you for calling)\b/i;
const help = /\b(?:how (?:can|may|could) (?:i|we) (?:help|assist)|what can (?:i|we) do for you)\b/i;
function quote(text: string) {
  const clean = text.trim().replace(/\s+/g, " ");
  if (/@|https?:|(?:\d[\s().+-]*){5,}|\[\d+(?:, *\d+)*\]/.test(clean)) return null;
  return clean.length <= 125 ? clean : clean.slice(0, 122).replace(/\s+\S*$/, "") + "…";
}

// Counts are computed only over the attached first turns. These are sample
// descriptions, never an inferred win rate, quality score or all-time trend.
export function openingAnswer(lines: AskSource[], repName?: string) {
  if (!lines.length) return null;
  const who = repName?.trim().split(/\s+/)[0] || "The rep";
  const n = lines.length;
  const texts = lines.map((line) => normalized(line.text));
  const greetings = texts.filter((t) => hello.test(t)).length;
  const offers = texts.filter((t) => help.test(t)).length;
  const named = repName
    ? texts.filter((t) => {
        const words = t.replace(/[^\p{L}'-]+/gu, " ").trim() + " ";
        return (
          ["this is ", "my name is ", "i'm ", "i am "].some((prefix) =>
            (" " + words).includes(" " + prefix + normalized(who) + " "),
          ) || (" " + words).includes(" " + normalized(who) + " speaking ")
        );
      }).length
    : 0;
  const count = (v: number) => (v === n ? (n === 2 ? "both" : `all ${n}`) : `${v} of ${n}`);
  const lead =
    n === 1
      ? `I found one recorded opening for ${repName ? who : "the rep"}.`
      : greetings
        ? `${who} opened ${count(greetings)} sampled calls with a greeting.`
        : `I checked ${n} recorded openings from ${repName ? who : "the rep"}.`;
  const details = [
    named && `${named} ${named === 1 ? "introduction" : "introductions"} by name`,
    offers && `${offers} ${offers === 1 ? "offer" : "offers"} to help`,
  ].filter(Boolean);
  const summary =
    n > 1 && details.length
      ? lead + " The opening lines included " + details.join(" and ") + "."
      : lead;
  const used = new Set<string>();
  const examples: string[] = [];
  for (const line of lines) {
    const snippet = quote(line.text);
    if (!snippet || used.has(normalized(snippet))) continue;
    used.add(normalized(snippet));
    examples.push(`“${snippet}” [${line.id}]`);
    if (examples.length >= 2) break;
  }
  if (!examples.length) examples.push("Open the excerpts to see the original wording.");
  return { answer: [summary, ...examples].join("\n\n"), citations: lines };
}
