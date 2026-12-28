import type { Evidence } from "./behavior-intelligence.ts";
import { screenedField } from "./sales-context.ts";

// A company profile can supply context for the coach, never the missing
// agenda of a particular appointment. Keep supported scheduling facts.
export function meetingEvidence(text: string, anchors: number[], source: Evidence[]) {
  const turns = anchors
    .map((id) => source[id])
    .filter((t) => t && t.speaker !== "unknown" && screenedField(t.text));
  const buyer = turns.filter((t) => t.speaker === "customer");
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const available = new Set(turns.flatMap((t) => words(t.text)));
  let result = text.replace(
    /\b((?:scheduled|upcoming|planned|arranged|booked|rescheduled) )([\p{L}-]+(?: [\p{L}-]+){0,4}) (meeting|appointment|demo|session)\b/giu,
    (all, prefix, description, noun) => {
      const topics = words(description).filter(
        (w) => !["and", "the", "a", "an", "or", "with", "for"].includes(w),
      );
      if (
        !topics.length ||
        /\b(?:a|an|the|not|no|new|their|this|that|next|first|another|his|her|our|my|your)\b/i.test(
          description,
        )
      )
        return all;
      return topics.every((w) => available.has(w)) ? all : prefix + noun;
    },
  );
  // A conflict can rule out one proposal without explaining a subsequent
  // move to a third slot. Require the buyer to link the reason to that change.
  result = result
    .replace(
      /\b(because of|due to|owing to) (?:an? |the |their |his |her )?(?:(?:earlier|scheduling|calendar|work|meeting|appointment|time|schedule) |\d{1,2}:\d{2} ){0,3}(?:conflict|overlap|clash)(?=[.!?;]|$)/gi,
      (claim, _, at: number) => {
        const prior =
          result
            .slice(0, at)
            .split(/[!?;]|\.(?:\s|$)/)
            .at(-1) ?? "";
        const slots = prior.match(/\b\d{1,2}:\d{2}\b/g) ?? [];
        if (
          !slots.length ||
          !/\b(?:chang\w*|mov\w*|reschedul\w*|switch\w*|instead|replac\w*)\b/i.test(prior)
        )
          return claim;
        const reasonTime = claim.match(/\b\d{1,2}:\d{2}\b/)?.[0];
        const linked = buyer.some((t) => {
          const times = t.text.match(/\b\d{1,2}:\d{2}\b/g) ?? [];
          return (
            slots.every((slot) => times.some((x) => x === slot)) &&
            (!reasonTime || times.some((x) => x === reasonTime)) &&
            /\b(?:because|due to|owing to)\b[^.?!]{0,55}\b(?:conflict|clash|overlap)\b/i.test(
              t.text,
            ) &&
            !/\b(?:not|never|maybe|possibly|if|no)\b|\?/i.test(t.text)
          );
        });
        return linked ? claim : "";
      },
    )
    .replace(/ +([.!?;])/g, "$1");
  // Strip an uncited device type even when the phone conversation is agreed.
  if (!buyer.some((t) => /\b(?:cell(?:phone)?|mobile)\b/i.test(t.text))) {
    result = result.replace(
      /\bcalling (?:their|his|her) (?:cell(?:phone)?|mobile)(?: phone)?\b/gi,
      "calling them",
    );
  }
  const accept =
    /\b(?:i|we)(?:['’]ve| have| just| already)? (?:accepted|confirmed) (?:your |the |that )(?:calendar )?(?:invite|invitation)\b/i;
  if (
    !buyer.some(
      (t) => accept.test(t.text) && !/\b(?:if|not|never|haven['’]t|didn['’]t)\b/i.test(t.text),
    )
  ) {
    const request = buyer.some(
      (t) =>
        /\b(?:send|shoot|email) (?:me|us) (?:a|an|the) (?:calendar )?(?:invitation|invite)\b/i.test(
          t.text,
        ) && !/\b(?:if|not|don['’]t|never)\b/i.test(t.text),
    );
    result = result.replace(
      /\b(the (?:buyer|customer|caller)) (?:has |already )?accepted (?:the|a|an) (?:calendar )?(?:invitation|invite)\b/gi,
      (_, owner) =>
        owner +
        (request
          ? " requested the invitation"
          : " did not confirm accepting the invitation in the cited exchange"),
    );
  }
  return result.replace(
    /requested the invitation and requested (a |an |the )/gi,
    "requested the invitation and $1",
  );
}
