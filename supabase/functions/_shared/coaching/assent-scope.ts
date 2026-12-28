import { meetingEvidence } from "./meeting-evidence.ts";
import type { Evidence } from "./behavior-intelligence.ts";

// Never promote a missing reply to an acceptance. Restrict these reductions
// to the cited exchange, including on cached reads. Do not infer a rejection.
export function scopeAssent(text: string, anchors: number[], source: Evidence[]) {
  text = meetingEvidence(text, anchors, source);
  if (!/\b(?:agreed|accepted|confirmed|committed)\b/i.test(text)) return text;
  const cited = anchors.map((i) => source[i]).filter((t) => t && t.speaker !== "unknown");
  const buyer = cited.filter((t) => t.speaker === "customer");
  const seller = cited.filter((t) => t.speaker === "rep");
  if (!buyer.length || !seller.length) return text;

  // A two-party recording can establish the buyer's acceptance of a
  // specialist call, without establishing that a third party accepted.
  let result = text.replace(
    /\b(the (?:buyer|customer|caller)) and (?:the |a |an )?(specialist|colleague|advisor|adviser|manager|accountant|consultant) agreed to (talk|speak|meet)(?! (?:with|to)\b)/gi,
    "$1 agreed to $3 with the $2",
  );

  // A confirmation after a choice of channels can settle a meeting without
  // resolving its format. A masked service name cannot supply the modality.
  if (
    seller.some(
      (t) =>
        /\b(?:or|either|alternatively)\b/i.test(t.text) &&
        /\b(?:phone|call|in person|stop (?:by|in)|come (?:by|in)|laptop|video)\b/i.test(t.text),
    )
  ) {
    const remote = /\b(?:online|virtual|remote|video|zoom|teams|meet link|web conference)\b/i;
    const chosen = buyer.some(
      (t) =>
        remote.test(t.text) &&
        !/\b(?:no|not|either|or|instead|maybe|possibly|if|rather than|can['’]t|don['’]t)\b|\?/i.test(
          t.text,
        ),
    );
    const proposal = seller.some(
      (t) =>
        remote.test(t.text) &&
        !/\b(?:or|either|alternatively|instead)\b/i.test(t.text) &&
        buyer.some(
          (b) =>
            b.turn_id === t.turn_id + 1 &&
            /^(?:yes|yeah|that works|sounds good|that['’]s fine)[.! ]*$/i.test(b.text.trim()),
        ),
    );
    if (!chosen && !proposal) {
      // An arrangement and its format can appear in separate clauses.
      // Preserve an accepted time without assigning an unchosen channel.
      result = result
        .replace(
          /\b((?:seller|rep|representative) (?:will|would) (?:set up|arrange|schedule) )an? (?:online|virtual|remote|video) (meeting|appointment|discussion|demo|call); (the (?:buyer|customer|caller)) accepted that format for (?=(?:next |this )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today)\b)/gi,
          (_, start, kind, actor) =>
            start +
            (/^appointment$/i.test(kind) ? "an " : "a ") +
            kind +
            "; " +
            actor +
            " agreed to meet on ",
        )
        .replace(/agreed to meet on (tomorrow|today)\b/gi, "agreed to meet $1");
      result = result.replace(
        /\b((?:agreed to|accepted|confirmed|booked|scheduled) )an? (?:online|virtual|remote|video) (meeting|appointment|discussion|demo|call)\b/gi,
        (_, start, kind) => start + (/^appointment$/i.test(kind) ? "an " : "a ") + kind,
      );
    }
  }
  const words = buyer.map((t) => t.text.toLowerCase().replaceAll("’", "'"));
  const canRelay =
    /\b(?:i|we) (?:can|could|might be able to) (?:send|forward|pass|share|relay) (?:this|that|it|the \w+) (?:on |along )?(?:to|with)\b/;
  const willRelay =
    /\b(?:(?:i|we)(?:'ll| (?:will|can definitely|promise to|agree to|am going to|are going to))) (?:send|forward|pass|share|relay)\b/;
  if (words.some((w) => canRelay.test(w)) && !words.some((w) => willRelay.test(w))) {
    result = result
      .replace(
        /\b(the (?:buyer|customer|caller)) (?:agreed|committed) to (?:send|forward|pass|share|relay) (?:this|that|it|the \w+) (?:on |along )?(?:to|with) (?:the |their |a |an )?[\w'-]+(?=[.!?,;]|$)/gi,
        "$1 mentioned possible forwarding without confirming it",
      )
      .replace(
        /, which (?:they|the buyer|the customer) (?:agreed|committed) to (?:forward|pass on|relay|send)(?=[.!?]|$)/gi,
        ". The buyer mentioned possible forwarding without confirming it",
      );
  }

  // A masked interval followed only by a courteous sign-off does not
  // support an appended agreement claim. A substantive reply still counts.
  const offer = seller.find((t) =>
    /\b(?:call|email|send|schedule|book|meet|forward|arrange|speak|talk|invite|connect|transfer|follow up)\b/i.test(
      t.text,
    ),
  );
  if (!offer) return result;
  const replies = buyer.filter((t) => t.turn_id > offer.turn_id);
  if (
    replies.length &&
    replies.every((t) =>
      /^(?:(?:ok(?:ay)?|all right|alright|great|fine)[,.! ]+)?(?:thank you(?: very much)?|thanks(?: so much)?|bye|goodbye)[,.! ]*$/i.test(
        t.text.trim(),
      ),
    ) &&
    source
      .slice(offer.turn_id + 1, replies[0].turn_id)
      .some((t) => /^\[(?:contact exchange|omitted)\]$/i.test(t.text.trim()))
  ) {
    result = result.replace(
      /(?:;|, and| and) the (?:buyer|customer|caller) (?:agreed|accepted|confirmed)(?=[.!?]|$)/gi,
      ", but acceptance is unclear",
    );
  }
  return result;
}
