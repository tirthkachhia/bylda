import type { Evidence } from "./behavior-intelligence.ts";
import type { AskSource } from "./ask-evidence.ts";

type Rep = { id: string; name: string };
const normalized = (text: string) =>
  text.normalize("NFKC").toLowerCase().replaceAll("’", "'").trim().replace(/\s+/gu, " ");

// Strip conversational wrappers only at sentence boundaries. Leave quotes
// and the original question intact for retrieval and the answer model.
function questionCore(question: string) {
  return normalized(question)
    .replace(/^(?:ok(?:ay)?|yeah|hey|thanks)[,!. ]+/, "")
    .replace(
      /^(?:(?:can|could|would) you )?(?:please |pls |plz )?(?=show |give |tell |write |rewrite |draft |summarize |review |analyze |compare |rate )/,
      "",
    )
    .replace(/(?:[, ]+(?:pls|plz|please|thanks))?[?!.]*$/, "");
}

const topic =
  /^(?:(?:the|their|his|her|those|these|that|this|a|an) )?(?:calls?|openers?|greetings?|openings?|intros?|discovery|qualification|budget|price|pricing|costs?|timing|timeline|value|roi|discounts?|competition|competitors?|urgency|pain|rapport|tone|pace|listening|questions?|the buyer|the prospect|risks?|concerns?|blockers?|negotiation|pitch|delivery|outcomes?|follow through|wins?|losses?|mtgs?|deal size|authority|discovery questions?|body language|buying signals?|red flags?|gatekeepers?|deal breakers?|their response|decision makers?|pain points?|objections?|pushback|push back|price objections?|pricing objections?|follow[ -]?ups?|next steps?|next moves?|action items?|close|closing|callbacks?|meetings?|demos?|strengths?|weaknesses|misses|feedback|coaching|practice|alternatives?|scripts?|examples?|evidence|quotes?|specifics?|details?|anything else|what else|more|another one|another|one more)$/;

function shortSubject(q: string) {
  const switchTo = q.match(
    /^(?:and|what about|how about|same (?:thing )?for|do (?:the )?same for) ([\p{L}'-]+(?: [\p{L}'-]+){0,2})$/u,
  )?.[1];
  if (
    switchTo &&
    !switchTo.includes("'s ") &&
    !topic.test(switchTo) &&
    !/^(?:why|then|now|if|what|how|when|where|which|any|more|else|another|doing|trying|handling|getting|booking|asking|making|sending|following|better|new|different|shorter|longer|tighten|rewrite|explain|show|give|do|make)\b/.test(
      switchTo,
    )
  )
    return switchTo;
  // Only parse a name before a recognized sales topic. Do not treat
  // arbitrary text or a prospect mentioned in dialogue as a rep.
  const compact = q.replace(/^(?:what about|how about|and|show me|give me) /, "");
  if (topic.test(compact)) return;
  const named = compact.match(/^([\p{L}'-]+(?: [\p{L}'-]+){0,2}?)'s (.+)$/u);
  if (named && topic.test(named[2])) return named[1];
  const label = compact.match(/^([\p{L}'-]+(?: [\p{L}'-]+)?)(?:[:,] | - )(.+)$/u);
  if (label && topic.test(label[2])) return label[1];
}

// Only resolve the subject of a rep question. A name in a buyer's quote or
// an objection must never select a different representative's archive.
export function askSubject(question: string) {
  const q = questionCore(question);
  const aboutOpening =
    /\b(?:(?:answer|open|begin|start|pick up) (?:(?:his|her|their|my|our|the|those|these|that|this|a) )?(?:phone|calls?|conversations?)|greet (?:the |his |her |their )?(?:caller|customer|buyer|prospect)s?|(?:call )?(?:openings?|openers?|opening lines?|greetings?))$/.test(
      q,
    );
  // Rep-owned questions can include a topic before the name. Match only
  // explicit rep roles and call ownership, never arbitrary names in dialogue.
  const candidate =
    q.match(
      /^(?:did|have|were|are) (?:any |all |some |most )?(?:of )?([\p{L}'-]+(?: [\p{L}'-]+){0,2}?)'s (?:calls?|deals?|opportunities|meetings?)\b/u,
    )?.[1] ??
    q.match(
      /^(?:when|after|if) (?:a |the )?(?:buyers?|customers?|prospects?|people|someone) [^"“”?,]{1,100},? (?:what|how) (?:did|does|should|could) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?) (?:ask|say|do|respond|handle|react|reply)\b/u,
    )?.[1] ??
    q.match(
      /^(?:what|which) [\p{L} -]{1,55} (?:did|do) (?:buyers?|customers?|prospects?) (?:mention|raise|discuss|say) (?:to|with) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?)(?:[?.!,]|$)/u,
    )?.[1] ??
    q.match(
      /^(?:how much (?:revenue|money)|what (?:sales|revenue)) (?:did|has) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?) (?:bring|make|generate|win|close|sell|book)\b/u,
    )?.[1] ??
    q.match(
      /^(?:(?:can|could|would) you )?(?:coach|train|give feedback to|give advice to) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?)(?: (?:on|about|with|for) .+)?$/u,
    )?.[1] ??
    q.match(
      /^what (?:should|could|can) (?:i|we) (?:tell|teach|show) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?) (?:about|regarding|to improve) (?:his|her|their) (?:calls?|pitch|intro|discovery|closing|openers?|follow[ -]?ups?|performance)\b/u,
    )?.[1] ??
    q.match(
      /^(?:what|which|where|how|look|find|show|summarize|identify|spot|analyze) [^"“”'?]{0,100}\b(?:in|from|across|throughout|on) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?)'s (?:calls?|conversations?|meetings?|demos?|pitches|recordings?)\b/u,
    )?.[1] ??
    q.match(
      /^(?:which|what) (?:objections?|concerns?|questions?|patterns?|issues?|challenges?|mistakes?) (?:keep |kept |are |were )?(?:coming up|come up|recurring|repeating|most common|common) for ([\p{L}'-]+(?: [\p{L}'-]+){0,2})$/u,
    )?.[1] ??
    q.match(
      /^what (?:are|were|do|did) (?:prospects|buyers|customers|leads) (?:push(?:ing)? back on|ask(?:ing)? about|object(?:ing)? to) (?:with|when talking to) ([\p{L}'-]+(?: [\p{L}'-]+){0,2})$/u,
    )?.[1] ??
    q.match(
      /\b(?:feedback|advice|suggestions|recommendations) (?:do you have|would you give) for ([\p{L}'-]+(?: [\p{L}'-]+){0,2})$/u,
    )?.[1] ??
    q.match(
      /^(?:how many|which) (?:deals|sales|opportunities|meetings) (?:did|has) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?) (?:win|lose|close|book|hold|convert|won|lost|closed)\b/u,
    )?.[1] ??
    q.match(
      /\b(?:win rate|sales outcomes?|crm outcomes?|close rate|conversion rate|closed deals?|lost deals?|won deals?) for ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?)$/u,
    )?.[1] ??
    q.match(
      /^(?:what|which) (?:[\p{L}-]+ ){1,4}?(?:did|does|should|could|can) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?) (?:ask|hear|handle|face|miss|get|improve|make|work|try|use|encounter|receive|raise|address|discuss|do|say|set|agree|book|commit|win|lose|close)\b/u,
    )?.[1] ??
    q.match(
      /^(?:did|does|could|should|can|has|is|was) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?) (?:get|land|push|lose|drop|earn|blow|pitch|ask|handle|improve|make|try|use|address|set|agree|book|commit|win|lose|close|confirm|follow|identify|explain|listen|doing|getting|able|ever|mention|say|secure|schedule|introduce)\b/u,
    )?.[1] ??
    q.match(
      /^(?:how(?: well)?|what|where|why) (?:is|was|did|does|can|should|could) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?) (?:doing|handling|performing|struggling|improving|need|struggle|miss|try|work|focus|change|practice|use|book|secure|listen|set|confirm|win|lose|end|sound|get|respond|say|ask)\b/u,
    )?.[1] ??
    q.match(
      /^(?:(?:show|give|tell|write|rewrite|draft|summarize|review|analyze|rate|evaluate|assess|improve|compare)(?: me)?(?: about)?|what (?:is|are|were|was)|how (?:is|are|was|were)|what's) ([\p{L}'-]+(?: [\p{L}'-]+){0,2}?)'s\s/u,
    )?.[1] ??
    q.match(
      /\b(?:script|feedback|advice|coaching|tips|suggestions|next steps?|practice|recommendations?|calls?|openings?) (?:for|by|from) (?!one |two |three |handling |improving |dealing |asking |addressing |making |a |an |the |my |our |his |her |their |these |this |that |those |each |every )([\p{L}'-]+(?: [\p{L}'-]+){0,2}?)(?:$| (?:on|about|for|to|when|based|using|if|in) )/u,
    )?.[1] ??
    q.match(
      /^(?:how(?: well)?|what|when|where|why) (?:did|does|do|is|was|should|could|can) ([\p{L}'-]+(?: [\p{L}'-]+){0,3}?) (?:improve|answer|open|begin|start|pick up|greet|respond|say|handle|address|ask|react|introduce|close|deal|perform|do|follow up|pitch|explain|discuss|qualify|overcome|manage)\b/u,
    )?.[1] ??
    q.match(
      /^(?:(?:show|give|tell)(?: me)?(?: about)?|what (?:are|were|was)|summarize|review|analyze|compare) ([\p{L}'-]+(?: [\p{L}'-]+){0,3}?)'s (?:call|opening|greeting|opener|performance|objection|conversation|pitch|response|follow-up)/u,
    )?.[1] ??
    shortSubject(q);
  const subject = candidate?.replace(/'s$/, "");
  const self =
    subject === "i" ||
    (aboutOpening && /\bmy (?:calls?|openings?|greetings?)$/.test(q) && !subject);
  const generic =
    /^(?:discovery|pricing|closing|prospecting|objections?|calls?|follow-up|outreach|qualification|i|me|us|myself|my|we|he|his|him|her|hers|she|they|them|their|you|this|that|today|tomorrow|yesterday|(?:the |my |our |this |that )?(?:rep|representative|agent|seller|caller|buyer|prospect|client|lead|contact|manager|person|other person|customer|team|reps|agents|sales rep|sales team)|everyone|people|anyone)$/;
  const name =
    subject &&
    !generic.test(subject) &&
    !/^(?:the|that|this|my|our|a|an|your|his|her|their|me|us|he|she|i|we|they|you|next|last|these|those|all|each|every) /.test(
      subject,
    )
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
  return {
    name,
    self,
    aboutOpening:
      aboutOpening ||
      /\b(?:openers?|opening|openings|greetings?|answer (?:his|her|their|the|my) calls?|start (?:his|her|the|their) calls?|introduc(?:e|tion))\b/.test(
        q,
      ),
    descriptive,
  };
}

// A follow-up about the same openings must use the same retained calls.
// A fresh named subject or explicit team question always starts a new search.
export function followsEvidence(
  question: string,
  previous?: { question: string; citations: unknown },
) {
  if (!previous || !Array.isArray(previous.citations) || !previous.citations.length) return false;
  const subject = askSubject(question);
  const q = questionCore(question);
  const fragment = q.replace(
    /^(?:and |what about |how about |any |show me |give me |more on )/,
    "",
  );
  const reference =
    /^(?:(?:what|which) (?:happened|came|was said) (?:next|before|after|right after|just before)(?: that| this)?|what (?:did (?:the )?(?:rep|buyer|prospect|customer|caller|seller) (?:say|ask|do) (?:next|in response|after that)|was (?:the )?(?:buyer|prospect|customer|caller|seller|rep)'s (?:response|reply|reaction))|(?:show me |give me |where (?:is|are) )?(?:the )?(?:exact |original |supporting )?(?:quotes?|evidence|timestamp|source|transcript|wording)(?: for (?:that|this))?)$/.test(
      q,
    ) ||
    /^(?:(?:write|give me|show me|draft) (?:a |an |the )?(?:\w+ )?(?:version|follow[ -]?up email|email|response|reply|script)(?: (?:based on|for|to) (?:that|this|it))?|make (?:it|that|this) sound (?:more |less )?(?:like me|natural|formal|professional|pushy|friendly)|how (?:could|should|can|would) (?:i|we|you) (?:respond|reply|react) to (?:that|this|it))$/.test(
      q,
    );
  const continuation =
    reference ||
    topic.test(fragment) ||
    /^(?:why(?: not| so| is that)?|how (?:so|come)|what (?:else|next|now|went wrong|worked|would you say|should i say(?: instead)?)|where exactly|go (?:on|deeper)|be (?:specific|more specific)|expand|elaborate|explain(?: that)?|keep going|show me|prove it|back (?:it|that) up|which (?:one|calls?)|give me (?:one|more|another(?: example)?)|try again|say that again|shorter|simpler|less (?:salesy|formal|pushy)|more (?:direct|natural|specific|casual|concise)|(?:make|keep) (?:it|that|this) (?:shorter|simpler|tighter|clearer|(?:more|less) [a-z]+)|(?:rewrite|rephrase|fix|shorten|tighten|simplify|expand on) (?:that|this|it)|(?:write|draft|give me|show me) (?:a |an |another |the )?(?:better |shorter |stronger |new |exact )?(?:version|one|line|script|reply|response|follow[ -]?up|example|opener)|turn (?:that|it|this) into (?:a |an )?(?:script|email|text))$/.test(
      q,
    );
  return (
    !subject.name &&
    (!subject.self || reference || /^what should i say(?: instead)?$/.test(q)) &&
    !/\b(?:team|everyone|(?:all|other|across|new|different|every) (?:the |my |our )?(?:calls?|reps?|sellers?|agents?)|my (?:calls?|performance|pipeline|numbers)|workspace|leaderboard|company[ -]wide|compare|versus|vs|(?:the|this|selected) (?:rep|agent|representative|seller))\b/.test(
      q,
    ) &&
    (continuation ||
      /\b(?:he|his|she|her|they|their|them|those|these|that opening|that greeting|instead|differently|that response|that moment|that call|say more|rewrite it|another example|him)\b/.test(
        q,
      ))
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
  const line = turns.slice(0, 13).find((t) => t.speaker === "rep" && t.text.trim());
  if (!line) return;
  // Some calls have a phone tree before a live person picks up. Only reset
  // the opening clock after explicit menu/transfer cues and a labeled pickup.
  const before = turns.slice(0, turns.indexOf(line));
  const pickup = before.at(-1);
  const menu = before.slice(0, -1);
  const transferred =
    pickup?.speaker === "customer" &&
    menu.length > 0 &&
    menu.every((t) => t.speaker !== "rep") &&
    menu.some((t) =>
      /\b(?:please press|dial|extension|first in line|valid response|please enter|call is transferred|hold while|your call will be|stay on the line)\b/i.test(
        t.text,
      ),
    ) &&
    // Phone menus can advertise voicemail as an option. Count a live
    // handoff only when the desk actually answers and speaks again.
    (!before.some((t) =>
      /\b(?:leave (?:a |your )?message|after the (?:beep|tone)|voicemail)\b/i.test(t.text),
    ) ||
      (/\b(?:my name is|how (?:can|may) i (?:help|assist))\b/i.test(pickup.text) &&
        !/\b(?:voicemail|leave a message|after the beep)\b/i.test(pickup.text) &&
        turns[turns.indexOf(line) + 1]?.speaker === "customer" &&
        turns[turns.indexOf(line) + 1]?.text.includes("?"))) &&
    /^(?:hi\b|hello\b|good (?:morning|afternoon|evening)|.{1,60}speaking|[\p{L} .&'-]{2,60}[.!]?$)/iu.test(
      pickup.text.trim(),
    ) &&
    line.start_s != null &&
    pickup.start_s != null &&
    line.start_s >= pickup.start_s &&
    line.start_s <= pickup.start_s + 30;
  const start = transferred ? pickup.start_s! : 0;
  const offset = transferred ? pickup.turn_id : 0;
  if (
    !Number.isSafeInteger(line.turn_id) ||
    line.turn_id < 0 ||
    line.turn_id > offset + 3 ||
    (line.start_s != null &&
      (!Number.isFinite(line.start_s) || line.start_s < 0 || line.start_s > start + 30)) ||
    !/\p{L}/u.test(line.text) ||
    /^\s*\[[^\]]+\]\s*$/.test(line.text) ||
    /\b(?:leave (?:your |a )?message|after the (?:tone|beep)|voice ?mailbox)\b/i.test(line.text)
  )
    return;
  // A connection check is often followed immediately by the real introduction.
  if (/^\s*(?:hello|hi|hey|yes|yeah|okay|can you hear me)[?.,!\s]*$/i.test(line.text)) {
    const next = turns
      .slice(0, offset + 6)
      .find(
        (t) =>
          t.turn_id > line.turn_id &&
          t.speaker === "rep" &&
          Number.isSafeInteger(t.turn_id) &&
          t.turn_id <= offset + 5 &&
          (t.start_s == null || (t.start_s >= 0 && t.start_s <= start + 30)) &&
          /\b(?:is (?:this|[a-z]+)|speak|speaking|calling|this is|i am|i'm|looking for|help|assist|my name|available)\b/i.test(
            t.text,
          ) &&
          !/\b(?:message|voicemail|beep|tone)\b/i.test(t.text),
      );
    if (next) return next;
  }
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
  const requested = texts.filter((t) =>
    /\b(?:is this|(?:speak|talk) (?:to|with)|is (?:he|she|[a-z]+) (?:in|available)|are (?:they|either of them) in|is (?:um )?[a-z]+[?,. ]+(?:is )?(?:he|she|they|in|available))\b/i.test(
      t,
    ),
  ).length;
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
        ? `${who} used a greeting in ${count(greetings)} sampled calls.`
        : `I checked ${n} recorded openings from ${repName ? who : "the rep"}.`;
  const details = [
    requested &&
      (requested === 1
        ? "1 check for the intended contact"
        : requested + " checks for the intended contact"),
    named && `${named} ${named === 1 ? "introduction" : "introductions"} by name`,
    offers && `${offers} ${offers === 1 ? "offer" : "offers"} to help`,
  ].filter(Boolean);
  const summary =
    requested > n / 2 && n >= 3
      ? who +
        " asked for someone or checked who was on the line in " +
        requested +
        " of " +
        n +
        " sampled openings." +
        (greetings ? " " + greetings + " began with a greeting" : "") +
        (named
          ? (greetings ? " and " : " ") + named + " included a self-introduction."
          : greetings
            ? "."
            : "")
      : n > 1 && details.length
        ? lead + " The opening lines included " + details.join(" and ") + "."
        : lead;
  const used = new Set<string>();
  const examples: string[] = [];
  for (const line of [...lines].sort(
    (a, b) => Number(b.text.length > 12) - Number(a.text.length > 12),
  )) {
    const snippet = quote(line.text);
    if (!snippet || used.has(normalized(snippet))) continue;
    used.add(normalized(snippet));
    examples.push(`“${snippet}” [${line.id}]`);
    if (examples.length >= 2) break;
  }
  if (!examples.length) examples.push("Open the excerpts to see the original wording.");
  return { answer: [summary, ...examples].join("\n\n"), citations: lines };
}
