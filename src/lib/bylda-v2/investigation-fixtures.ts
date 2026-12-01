/** Separate illustrative cohorts from the named canonical investigation frames. Do not sum across these views. */
export const suggestedPatterns = [
  {
    id: "discount",
    title: "Price → immediate discount → “let me think”",
    calls: 6,
    reps: 4,
    maturity: "Developing",
    note: "Not confirmed by anyone yet",
  },
  {
    id: "family",
    title: "Spouse mentioned → no follow-up question",
    calls: 5,
    reps: 3,
    maturity: "Limited",
    note: "Not confirmed by anyone yet",
  },
  {
    id: "summary",
    title: "Summary before quote → next step set",
    calls: 7,
    reps: 5,
    maturity: "Developing",
    note: "Association only",
  },
];
export const clarificationSegments = [
  { name: "Price", observed: 8, eligible: 26 },
  { name: "Timing", observed: 3, eligible: 7 },
  { name: "Spouse or family", observed: 2, eligible: 4 },
  { name: "Existing coverage", observed: 1, eligible: 2 },
];
export const clarificationWeeks = [
  [3, 7],
  [3, 6],
  [3, 7],
  [3, 8],
  [2, 6],
  [3, 7],
  [2, 6],
  [1, 7],
] as const;
export const investigationEvidence = [
  {
    id: "price-acme",
    time: "09:18",
    name: "Acme · Jordan Richards",
    reading: "Answered before clarifying",
    quote: "I can take twenty dollars off.",
    group: "Supporting",
  },
  {
    id: "price-cedar",
    time: "12:15",
    name: "Cedar · Alex Morales",
    reading: "Clarified first",
    quote: "Compared with what you have today?",
    group: "Contradictory",
  },
  {
    id: "price-northstar",
    time: "05:31",
    name: "Northstar · Morgan Shah",
    reading: "Answered before clarifying",
    quote: "I can look for a cheaper option.",
    group: "Supporting",
  },
  {
    id: "price-summit",
    time: "26:40",
    name: "Summit · Devin Turner",
    reading: "Resolved without clarifying",
    quote: "Fair. The premium is what it is, though.",
    group: "Contradictory",
  },
];
export const buyerContexts = [
  {
    id: "question",
    label: "Clear question",
    description: "Explicit request for information",
    eligible: 5,
    direct: 4,
    clarifies: 1,
  },
  {
    id: "price",
    label: "Price concern",
    description: "Concern about price or value",
    eligible: 6,
    direct: 4,
    clarifies: 2,
  },
  {
    id: "ambiguous",
    label: "Ambiguous concern",
    description: "Underlying concern not yet established",
    eligible: 10,
    direct: 7,
    clarifies: 3,
  },
];
export const buyingSignals = [
  {
    id: "start",
    title: "Asks when coverage would start",
    calls: 21,
    nextStep: 14,
    noNextStep: 3,
    unknown: 4,
    response: "Answers, rarely asks for the step",
  },
  {
    id: "family",
    title: "Asks about adding a family member",
    calls: 12,
    nextStep: 7,
    noNextStep: 3,
    unknown: 2,
    response: "Explains options",
  },
  {
    id: "payment",
    title: "Asks how payment works",
    calls: 18,
    nextStep: 9,
    noNextStep: 6,
    unknown: 3,
    response: "Explains billing",
  },
  {
    id: "benefit",
    title: "Repeats the benefit back",
    calls: 6,
    nextStep: null,
    noNextStep: null,
    unknown: null,
    response: "Varies",
  },
];
export const objectionResponses = [
  {
    title: "Asks what it is compared with",
    used: 8,
    resolved: 6,
    known: 8,
    example: "Cedar · 12:15",
  },
  { title: "Offers a discount", used: 7, resolved: 2, known: 6, example: "Acme · 09:18" },
  { title: "Restates the value", used: 6, resolved: 2, known: 5, example: "Summit · 26:40" },
  { title: "Sends information", used: 5, resolved: 0, known: 3, example: "Northstar · 05:31" },
];
