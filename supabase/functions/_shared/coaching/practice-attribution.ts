import type { Evidence } from "./behavior-intelligence.ts";
import { screenedField } from "./sales-context.ts";

const normalize = (s: string) => s.toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ").trim();
const service =
  /^(?:\[name\] )?do you (?:guys )?(?:provide|offer|support|handle) ([a-z -]{3,60})\?$/;

// Only recover a direct answer to the same question. A general yes elsewhere,
// a product list, a conditional answer or a customer's own yes cannot qualify.
function explicitAnswer(source: Evidence[], proof: Set<number>, scenario: string) {
  const request =
    normalize(scenario)
      .split(/(?<=[.!?])\s+/)
      .at(-1) ?? "";
  const subject = service.exec(request)?.[1];
  if (
    !subject ||
    /\b(?:if|or|and|without|except|guaranteed|free|unlimited|always|all)\b/.test(subject)
  )
    return;
  for (const id of proof) {
    const q = source[id],
      a = source[id + 1];
    if (
      q?.speaker !== "customer" ||
      a?.speaker !== "rep" ||
      !proof.has(id + 1) ||
      !screenedField(q.text) ||
      !screenedField(a.text)
    )
      continue;
    if (
      normalize(q.text)
        .replace("you guys ", "you ")
        .replace(/^\[name\] /, "") !== request
    )
      continue;
    if (!/^yes,? (?:(?:uh|um),? )?we do[.!]?$/.test(normalize(a.text))) continue;
    if (
      source
        .slice(id + 2)
        .some(
          (t) =>
            t.speaker === "unknown" ||
            /\b(?:no|not|actually|only|unless|depends|correction|mistaken|except|\w+n't|cannot|wrong|if|sorry|but|check first|misspoke|however|wait|unsure|unavailable|discontinued|rather|clarify|mistake|unfortunately|incorrect|take that back)\b/.test(
              normalize(t.text),
            ),
        )
    )
      return;
    return a.text
      .trim()
      .replace(/\b(?:uh|um),?\s+/i, "")
      .replace(/([^.!])$/, "$1.");
  }
}

// Preserve the model's questions and constraints. Only remove a speculative
// reason when the buyer's permission stands independently in both versions.
export function attributePractice(
  source: Evidence[],
  anchors: number[],
  scenario: string,
  question: string,
) {
  const proof = new Set(anchors);
  const buyer = anchors
    .map((id) => source[id])
    .filter((t) => t?.speaker === "customer" && screenedField(t.text))
    .map((t) => normalize(t.text));
  // A conditional suggested by the seller isn't background supplied by
  // the buyer. Drop only a separable situational preface before an already
  // supported callback preference. Never turn a condition into permission.
  const conjecture =
    /^(?:i(?:['’]m| am)|we(?:['’]re| are)) (?:in|handling|working on|dealing with) (?:an? |the )?([\p{L} -]{3,52}), (?:and|but|so) (?=(?:a later call|calling later|another time) (?:is|would be|works)\b)/iu.exec(
      scenario,
    );
  if (conjecture) {
    const topic = normalize(conjecture[1]);
    const mentioned = source.some(
      (t) => t.speaker === "customer" && normalize(t.text).includes(topic),
    );
    const guessed = source.some(
      (t) =>
        t.speaker === "rep" &&
        screenedField(t.text) &&
        /\b(?:if you|assuming|suppose|maybe|probably|guessing|wondering if)\b/.test(
          normalize(t.text),
        ) &&
        normalize(t.text).includes(topic),
    );
    if (
      !mentioned &&
      guessed &&
      !/\b(?:only|until|after|unless|before|not|never|if|why)\b/.test(topic) &&
      buyer.some(
        (t) =>
          /\b(?:give (?:us |me )?a call back|call (?:us |me )?back|later (?:time|call)|better time)\b/.test(
            t,
          ) && !/\b(?:if|unless|only|not|never|don't|can't|won't|do not)\b/.test(t),
      )
    ) {
      const remainder = scenario.slice(conjecture[0].length);
      scenario = remainder.charAt(0).toUpperCase() + remainder.slice(1);
    }
  }
  const preface =
    /^(?:i(?:['’]m| am)|we(?:['’]re| are)) (?:busy|tied up|swamped) (?:with|due to|because of) ([\p{L} -]{3,55}), but (?=you (?:can|may) (?:call|reach out)\b)/iu.exec(
      scenario,
    );
  if (
    preface &&
    !/\b(?:not|unless|until|only|if|after|before)\b/i.test(preface[1]) &&
    !buyer.some((t) => t.includes(normalize(preface[1]))) &&
    buyer.some(
      (t) =>
        /\b(?:go ahead and (?:give (?:me |us )?a )?call|you (?:can|may) (?:call|reach out))\b/.test(
          t,
        ) && !/\b(?:if|unless|only|not|never)\b/.test(t),
    )
  ) {
    scenario = scenario.slice(preface[0].length).replace(/^you/i, "You");
  }
  // Keep uncertainty about prices, eligibility and any actual follow-up issue.
  // Replace only a generic hedge, never an assertion or a qualification.
  const hedge =
    /^(?:I understand (?:that['’]s|that is) your question[;,] )?I(?:['’]d| would|['’]ll| will)? (?:need to|have to) (?:check|verify|confirm)(?: (?:that|the specifics|the details))?\. (?=(?:What|Which|How|Where|When|Who)\b)/i;
  if (hedge.test(question)) {
    const answer = explicitAnswer(source, proof, scenario);
    if (answer) question = question.replace(hedge, answer + " ");
  }
  return { scenario, question };
}
