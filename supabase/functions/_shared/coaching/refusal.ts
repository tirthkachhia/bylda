export const respectRefusal =
  "Acknowledge the buyer’s decision and end the pitch. Respect any request to stop contact.";
export function isBuyerRefusal(text: string) {
  const words = text.trim().toLowerCase().replaceAll("’", "'");
  return /\b(?:unsubscribe me|remove my number|stop (?:texting|messaging|reaching out)|no more (?:calls|emails|texts)|(?:don't|do not) (?:reach out|text|send me)|please hang up|we(?:'ll| will) pass)\b|^(?:no|nope)[.!\s]*$|\b(?:no[,\s]+thank(?:s| you)|(?:i'm |we're )?not interested|(?:do not|don't|stop) (?:call|email|contact|message)(?:ing)?(?: me| us)?\b|take me off (?:your|the) list|remove me from (?:your|the) list|(?:do not|don't|did not|didn't) (?:agree|consent)|(?:do not|don't) want (?:it|this|to (?:buy|proceed|continue|move forward|sign up))|not agreeing|absolutely not|i(?:'ll| will) pass|leave me alone)\b/.test(
    words,
  );
}
