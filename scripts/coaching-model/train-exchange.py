"""Contrastive synthetic buyer turns. No transcript text, identifiers or call grades."""
import json
import re
from pathlib import Path
import numpy as np

examples = {
    "routing": [
        "he is out today", "which department did you need", "may i tell her who is calling",
        "you want our front desk", "you have the wrong number", "let me transfer you",
        "she is not available", "i can take a message", "he is in a meeting",
        "i am not the right person", "try the other office", "do you have an extension",
        "i will put you through", "what is this regarding", "who are you looking for",
        "i can give you the number", "you have reached reception", "who did you say was calling"
    ],
    "calendar": [
        "next week is much better", "yes send me the invite", "lets aim for next week",
        "can we reschedule for friday", "morning works best", "can we do tuesday afternoon",
        "i have an appointment then", "we should set up a meeting", "send a calendar invite",
        "can we move it to wednesday", "i am free after lunch", "when is the meeting",
        "that week is busy but next week works", "we need to set up an appointment"
    ],
    "timing": [
        "i am busy right now", "i cannot talk right now", "i have to go",
        "i am in the middle of something", "this is a bad time to talk",
        "i need to get back to work", "i only have a minute", "i am in a meeting right now",
        "this is not a good time", "i am late for a call", "i do not have time to talk"
    ],
    "cost": [
        "it is too expensive", "i am worried about the cost", "the price is very high",
        "we cannot afford it", "this costs more than we can pay", "we are over budget",
        "the fees keep going up", "we are paying too much", "that is above our budget",
        "hard to justify the price", "i doubt we can afford that", "the increase is a problem"
    ],
    "friction": [
        "nobody calls me back", "i have not heard back", "we had trouble getting help",
        "our team struggles with it", "i keep getting passed around", "i still cannot reach anyone",
        "i am frustrated with the service", "our support request is still open",
        "i tried calling several times", "this is still unresolved", "we cannot get an answer",
        "i am not happy with our service", "i am having a hard time getting through"
    ],
    "resistance": [
        "we are all set thanks", "already covered and happy", "we like our current service",
        "we have no reason to change", "we prefer to stay", "we are happy with our provider",
        "switching would be difficult", "not looking to switch", "we are under contract",
        "we already have everything we need", "i am hesitant about changing vendors",
        "we do not need another system", "we are satisfied", "i would rather keep what works",
        "we are good with what we have", "we are not going to change"
    ],
    "setup": [
        "we use a local company", "we are using another system", "we have another vendor",
        "we run it in house", "we already have a provider", "our accountant does it",
        "we handle it ourselves", "we do it manually", "we have a plan through another company",
        "i run payroll myself", "our office manages it", "we use software",
        "we do everything online", "we have a third party", "we process it here",
        "we track hours separately", "we pay through a service", "we are with a different provider"
    ],
    "other": [
        "what does that cost", "is it expensive", "how much is the price",
        "do you have a plan", "how would i switch", "that sounds good", "that is right",
        "how does that work", "sure why not", "what was the name again",
        "what do i need to do", "what service is this", "are you calling about payroll",
        "yes we have employees", "i have a question", "do you offer support",
        "where are you based", "i just need information", "i am happy to talk",
        "we have time", "nothing really", "we are looking at different options"
    ],
}


def features(text):
    words = re.findall("[a-z]+", text.lower())
    return set(words + [" ".join(pair) for pair in zip(words, words[1:])])


def fit():
    rows = [(features(s), i) for i, group in enumerate(examples.values()) for s in group]
    vocab = sorted(set.union(*(v for v, _ in rows)))
    x = np.array([[float(k in v) for k in vocab] for v, _ in rows])
    y = np.eye(len(examples))[[i for _, i in rows]]
    w = np.zeros((len(vocab), len(examples)))
    for _ in range(500):
        p = np.exp(x @ w)
        p /= p.sum(1, keepdims=True)
        w -= 0.04 * (x.T @ (p - y) + 0.18 * w)
    return {"labels": list(examples), "weights": dict(zip(vocab, np.rint(w * 100).astype(int).tolist()))}


if __name__ == "__main__":
    path = Path(__file__).resolve().parents[2] / "supabase/functions/_shared/coaching/exchange-weights.ts"
    path.write_text("// Generated with scripts/coaching-model/train-exchange.py from synthetic examples.\n"
                    "// prettier-ignore\nexport const exchangeWeights = " + json.dumps(fit(), separators=(",", ":")) + " as const;\n")
