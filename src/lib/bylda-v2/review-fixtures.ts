import type { DevelopmentObjective } from "./types";
/** Separate illustrative design examples; never complete the existing 12-of-20 objective. */
export function createReviewExamples(): DevelopmentObjective[] {
  return [
    {
      id: "jordan-comparison-example",
      version: 1,
      title: "Clarify before answering price",
      behavior: "clarification",
      participantIds: ["jordan"],
      baseline: {
        observed: 2,
        eligible: 9,
        period: { start: "2026-11-01", end: "2026-11-21", label: "Before · Nov 1–21" },
      },
      followUp: {
        observed: 7,
        eligible: 11,
        period: { start: "2026-12-01", end: "2026-12-21", label: "After · Dec 1–21" },
      },
      targetEligible: 11,
      status: "review",
      evidenceIds: [],
      observationEnd: "2026-12-21",
      history: [{ status: "review", at: "Illustrative review state" }],
      illustrativeReview: true,
    },
    {
      id: "priya-follow-up-example",
      version: 1,
      title: "Confirm next step with a time",
      behavior: "next-step",
      participantIds: ["priya"],
      baseline: {
        observed: 2,
        eligible: 5,
        period: { start: "", end: "", label: "Before the objective" },
      },
      followUp: {
        observed: 2,
        eligible: 4,
        period: { start: "", end: "", label: "After (2 weeks)" },
      },
      priorWindow: {
        observed: 6,
        eligible: 6,
        period: { start: "", end: "", label: "During" },
      },
      targetEligible: 6,
      status: "follow-up",
      evidenceIds: [],
      observationEnd: "",
      history: [{ status: "follow-up", at: "Illustrative follow-up state" }],
      illustrativeReview: true,
    },
  ];
}
