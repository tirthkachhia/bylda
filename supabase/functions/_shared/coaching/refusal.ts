export function requestsDoNotCallList(text: string) {
  return /\b(?:put|add|place|include|want|need|like|wish|asking|request)(?:\s+[a-z’'‐-―-]+){0,8}\s+(?:do[ -]not[ -](?:call|contact)|no[ -]call|dnc)[ -]list\b/i.test(
    text,
  );
}
export const respectRefusal =
  "Acknowledge the buyer’s decision and end the pitch. Respect any request to stop contact.";
export function isBuyerRefusal(text: string) {
  // A first-person description of submitting work by phone is not a request
  // to stop contact. Still scan the rest of the turn for an actual opt-out.
  const words = text
    .trim()
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/\b(?:i|we) (?:don't|do not) call (?:it|payroll|our payroll|my payroll) in\b/g, " ");
  return (
    requestsDoNotCallList(words) ||
    /\b(?:unsubscribe me|remove my number|stop (?:texting|messaging|reaching out)|no more (?:calls|emails|texts)|(?:don't|do not) (?:reach out|text|send me)|please hang up|we(?:'ll| will) pass)\b|^(?:no|nope)[.!\s]*$|\b(?:no[,\s]+thank(?:s| you)|(?:i'm |we're )?not interested|(?:do not|don't|stop) (?:call|email|contact|message)(?:ing)?(?: me| us)?\b|take me off (?:your|the) list|remove me from (?:your|the) list|(?:do not|don't|did not|didn't) (?:agree|consent)|(?:do not|don't) want (?:it|this|to (?:buy|proceed|continue|move forward|sign up))|not agreeing|absolutely not|i(?:'ll| will) pass|leave me alone)\b/.test(
      words,
    )
  );
}
