"""Fit the small question classifier from invented examples only. No file inputs."""
import json
import re
from pathlib import Path
import numpy as np

examples = {
    "admin": [
        "how are you doing this morning", "how has your day been", "how is it going",
        "could i speak to the payroll contact", "is the manager available to talk",
        "can you transfer me to the office", "am i calling the right business",
        "could you connect me with whoever handles that", "can you put me through",
        "can you give me a number to call", "can i leave a message with you",
        "are you on mountain time", "what time zone are you in",
        "did i catch you at a good time", "was that clear", "is that okay with you",
        "who should i speak with", "is the person in charge available",
        "could i get your contact information", "is this still your best phone number",
        "could we chat on friday", "can we set up a time", "when can we meet",
        "does next week work for a meeting", "do you have time this week",
        "could we meet before the holidays", "do you want tomorrow morning",
        "would you prefer monday morning or afternoon", "how about this morning",
        "what time works for you", "can we book an appointment", "are you free next week",
        "who is your main contact", "who would be the point of contact there",
        "may i get your name", "do i have the right number", "who am i speaking with",
        "are you the contact for this", "do you have a moment", "can you hear me",
        "is this a bad time", "can i call you next week", "does that sound good",
        "you know what i mean right", "i wish i knew right", "i wish i could",
        "let me call back okay", "i am just the scheduler right", "we can send a quote right",
        "would you like an email", "what is your email address", "where do i send it",
        "how many minutes can we schedule", "how many appointments do we have",
    ],
    "headcount": [
        "are there more than a dozen employees", "are you over ten staff",
        "do you have fewer than ten employees", "is your team under fifty people",
        "roughly how many employees are working now", "how many people across locations",
        "how many people are on the payroll at your sites", "how many are on staff",
        "how many people work for you", "how many employees are there in total",
        "how many employees work there", "what is your headcount", "what size is your team",
        "how large is the workforce", "how many staff members are paid",
        "how many total employees are on payroll", "how many workers are on your team",
        "what is the number of employees", "how many people do you employ",
        "how many full time employees are there", "what is your employee count",
        "how many people do you pay", "how many employees are at each location",
    ],
    "benefits": [
        "do staff receive retirement benefits", "do you offer a retirement savings plan",
        "is there an employee retirement plan",
        "do you give employees access to a pension", "do you have a retirement program",
        "is retirement included for staff", "are retirement benefits available to workers",
        "do employees receive any retirement benefits", "do you provide a pension plan",
        "how are retirement benefits handled", "what retirement options do employees have",
        "do all workers get a retirement benefit",
    ],
    "provider": [
        "who do you currently use for payroll", "what are you using for that today",
        "who is your current provider", "which software do you run it on",
        "do you use a service or run payroll yourself", "what provider are you with now",
        "are you using a vendor for that", "are you still with that company",
        "who are you currently with", "which system do you use for payroll",
        "what application handles your payroll", "who processes your payroll now",
    ],
    "employeeBenefits": [
        "what benefits do employees have", "do staff have medical benefits",
        "do you offer your employees any benefits", "do you provide employee benefits",
        "are your workers enrolled in health benefits", "what benefits are offered",
        "what portion of benefits do employees pay", "are employees paying for benefits",
        "do employees share the cost of health coverage", "do you have benefits for staff",
    ],
    "timekeeping": [
        "how are hours entered for payroll", "what do you use for time clocks",
        "do you use time clocks", "how do you track time at each site",
        "how do timesheets get to payroll", "how are you collecting hours",
        "how do staff clock in", "how are you handling time tracking",
        "is the clock connected to payroll", "do you record hours by location",
    ],
    "serviceScope": [
        "is payroll included with hr", "does it cover both hr and payroll",
        "is that hr only or do you use payroll too", "just human resources or payroll as well",
        "do you have hr alongside payroll", "is that for hr or payroll",
        "does payroll come with the hr platform", "do you run hr and payroll together",
    ],
    "scope": [
        "was your last conversation about payroll", "did we discuss time tracking",
        "did you talk about the software before", "was that just about time clocks",
        "what did you discuss last time", "did the discussion include time clocks",
        "was payroll part of the discussion", "did you also discuss payroll",
        "did anyone mention payroll", "was that conversation only about scheduling software",
        "did you talk about anything besides payroll", "were you talking about time clocks",
    ],
    "cost": [
        "were there changes to the premiums", "have costs changed at renewal",
        "did your premium go up", "was there a large price increase", "what was the renewal rate",
        "have the premiums jumped", "have there been increases in premiums",
        "did fees change since last year", "how much did your rates go up",
    ],
    "scale": [
        "is the payroll small or large", "would you call that a big payroll",
        "is your payroll bigger or smaller", "what is your payroll volume",
        "what size payroll are we talking about", "is that a smaller payroll",
        "how large is your payroll", "do you have a big or small payroll",
    ],
    "general": [
        "what is important to you",
        "how do you handle payroll", "who manages the process", "how often do you pay people",
        "what would you change", "what does the team need", "is there anything you would change",
        "what is the main issue", "what do you want to protect", "who is this for",
        "are you shopping for coverage", "what is your budget", "how much can you spend",
        "how long have you used that provider", "what would be useful", "what do you need help with",
        "what does success look like", "who else needs to be involved", "how does it work",
        "what happens when it goes wrong", "how do you track time", "what about payroll",
        "what will you keep", "what do you want from a meeting", "is cost an issue",
        "who do you want covered", "who makes the decision",
        "what did your last renewal cost", "how does your staff do that",
        "would that be for you or someone else", "what did you want to cover",
        "how many days does it take", "what is your biggest challenge this week",
    ],
}


def features(s):
    words = re.findall("[a-z]+", s.lower())
    words = [w for w in words if w not in "i it is this do you we my your that a the and or to can for in are have there um uh so yeah right now just what of on they guys was be would".split()]
    return set(words + [a + " " + b for a, b in zip(words, words[1:])])


def fit():
    labels = list(examples)
    data = [(features(s), i) for i, group in enumerate(examples.values()) for s in group]
    vocab = sorted(set.union(*(v for v, _ in data)))
    x = np.array([[float(k in v) for k in vocab] for v, _ in data])
    y = np.eye(len(labels))[[i for _, i in data]]
    weights = np.zeros((len(vocab), len(labels)))
    for _ in range(500):
        p = np.exp(x @ weights)
        p /= p.sum(1, keepdims=True)
        weights -= 0.05 * (x.T @ (p - y) + 0.14 * weights)
    return {"labels": labels, "weights": dict(zip(vocab, np.rint(weights * 100).astype(int).tolist()))}


if __name__ == "__main__":
    path = Path(__file__).resolve().parents[2] / "supabase/functions/_shared/coaching/practice-weights.ts"
    path.write_text("// Generated by scripts/coaching-model/train-practice.py from synthetic text.\n// prettier-ignore\n"
                    "export const practiceWeights = " + json.dumps(fit(), separators=(",", ":")) + " as const;\n")
