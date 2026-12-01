import type { Fingerprint, ReportSnapshot } from "./types";
/** Dated illustrative snapshots transcribed from canonical report nodes, never generated from another cohort. */
export function createReportFixtures(
  personal: ReportSnapshot,
  teamFingerprint: Fingerprint,
): ReportSnapshot[] {
  const unmeasured: Fingerprint = {
    discovery: null,
    clarification: null,
    listening: null,
    premature: null,
    "next-step": null,
  };
  const team: ReportSnapshot = {
    ...personal,
    id: "team-2026-11",
    title: "Team behavioral intelligence",
    scope: "team",
    ownerId: null,
    audience: "Inside sales",
    cadence: "monthly",
    series: "LEADERSHIP INTELLIGENCE",
    calls: 142,
    period: { start: "2026-10-31", end: "2026-11-29", label: "October 31 – November 29, 2026" },
    coverageLine:
      "142 analyzed conversations · 24 discovery opportunities · 26 objection situations",
    headline: "Discovery is improving. Objections need attention.",
    introduction:
      "Discovery and next-step confirmation are developing strengths. Representatives more often answered before establishing the underlying concern, and concerns more often persisted. The primary development direction is to clarify before moving toward logistics.",
    executiveNote:
      "Compared with the previous 30 days. Prior discovery and next-step counts are not supplied; do not invent their denominators.",
    fingerprint: teamFingerprint,
    chapters: [
      {
        id: "clarification",
        title: "Objections are answered before concerns are understood",
        body: "Representatives often respond to an objection before establishing whether the buyer is concerned about price, product suitability or decision readiness. Clarified first: 8/26. Responded first: 18/26. Of the 18 direct responses, five concerns resolved and 13 persisted. Alternative interpretations include buyer readiness, product context and objection type. Observational association, not cause.",
      },
      {
        id: "discovery",
        title: "Needs are explored more often",
        body: "18 of 24 opportunities · six representatives improved. Consequence-focused follow-ups appeared in more conversations. Two representatives showed no change.",
      },
      {
        id: "next-step",
        title: "Next steps are confirmed more specifically",
        body: "16 of 24 eligible opportunities. Action, timing and owner were stated aloud. Where uncertainty was open, a confirmed step often did not hold.",
      },
      {
        id: "assurance",
        title: "Coverage assurance statements need review",
        body: "Two events · not yet reviewed. Flagged for human review. Bylda does not judge accuracy or compliance on its own. Source preview not provided.",
      },
      {
        id: "development",
        title: "Behavioral development",
        body: "Clarify before responding · six representatives · track clarified-first behavior for the next 30 days. Share a discovery example · two representatives · measure follow-ups per opportunity. Review assurance wording · manager · record events reviewed.",
      },
      {
        id: "coverage",
        title: "Coverage and limits",
        body: "One partial transcript excluded from talk-time measures. Two conversations still processing are not included. Use comparable opportunity types when measuring change.",
      },
    ],
    limitations: [
      "Illustrative dated snapshot; source recordings are not attached.",
      "Opportunity types, buyer readiness and product context are uncontrolled. No causal conclusion is established.",
    ],
    printChapterGroups: undefined,
    emailSummary: undefined,
    emailFocus: undefined,
    available: true,
  };
  const managerWeekly: ReportSnapshot = {
    ...personal,
    id: "manager-2026-11-29",
    title: "Weekly leadership intelligence",
    scope: "manager",
    ownerId: null,
    audience: "Prepared for Taylor Brooks",
    cadence: "weekly",
    series: "LEADERSHIP INTELLIGENCE",
    calls: 38,
    coverageLine: "38 analyzed calls · 3 representatives need review",
    headline: "Three representatives need review.",
    introduction:
      "The weekly archive identifies three representatives requiring review across 38 analyzed calls. The detailed observations, names and supporting conversations are not available in this illustrative snapshot.",
    executiveNote:
      "No fingerprint, outcome graph or trend can be populated without the underlying findings.",
    fingerprint: unmeasured,
    evidenceIds: [],
    chapters: [
      {
        id: "priorities",
        title: "Coaching priorities",
        body: "Representative names, eligible opportunities, examples and recommended adjustments are unavailable for this weekly sample.",
      },
      {
        id: "coverage",
        title: "Coverage and limits",
        body: "A complete leadership report may include behavioral changes, buyer concerns, outcome relationships, methodology execution and coaching progress. Include those chapters only when supported by the selected reporting period.",
      },
    ],
    limitations: [
      "No weekly behavioral rates, buyer outcomes, prior-week comparison or source recordings are supplied here.",
      "Private illustrative weekly snapshot; do not fill missing observations from the monthly cohort.",
    ],
    emailSummary:
      "The weekly archive identifies three representatives requiring review across 38 analyzed calls. The detailed observations, names and supporting conversations are not available in this illustrative snapshot.",
    emailFocus:
      "Review the weekly publication. Detailed coaching priorities are unavailable in this example. No weekly behavioral rates or outcome comparisons are supplied.",
    printChapterGroups: undefined,
    available: true,
  };
  const managerMonthly: ReportSnapshot = {
    ...team,
    id: "manager-monthly-2026-11",
    title: "Monthly behavioral intelligence",
    scope: "manager",
    audience: "Prepared for Taylor Brooks",
    calls: null,
    period: { start: "2026-11-01", end: "2026-11-30", label: "November 1–30, 2026" },
    coverageLine: "Private · monthly · illustrative",
    headline: "Discovery improved. Price clarification needs attention.",
    introduction:
      "Needs discovery was observed in 18 of 24 opportunities, up from the previous period. Clarification was observed in 8 of 26 price and other objection situations, down from 12 of 28.",
    executiveNote:
      "The cause is not established. Investigate changes in opportunity mix before attributing a difference to representatives.",
    chapters: [
      {
        id: "changes",
        title: "Behavioral changes",
        body: "Clarification: prior 12/28 · current 8/26 · −12.1 percentage points calculated from unrounded proportions. Prior discovery count is not supplied.",
      },
      {
        id: "priorities",
        title: "Where coaching time may help",
        body: "Morgan Shah · objection clarification · 0 of 4. Devin Turner · pause after a concern · 0 of 2. Jordan Richards · next-step confirmation · 3 of 4. Use these limited observations to select conversations, not rank representatives.",
      },
      {
        id: "coverage",
        title: "Evidence and limits",
        body: "Review relevant source moments before assigning an objective. No individual sales outcome or causal effect is established.",
      },
    ],
    limitations: [
      "This is the private monthly manager example. It is not the November 23–29 weekly report.",
      "Limited coaching evidence; source recordings unavailable.",
    ],
  };
  return [
    team,
    managerWeekly,
    personal,
    managerMonthly,
    {
      ...personal,
      id: "morgan-weekly-unavailable",
      title: "Individual manager view",
      scope: "manager",
      ownerId: null,
      audience: "Morgan Shah",
      calls: 5,
      headline: "No clarification in eligible moments",
      available: false,
    },
    {
      ...team,
      id: "daily-unavailable",
      title: "Team daily",
      cadence: "daily",
      period: { start: "2026-11-27", end: "2026-11-27", label: "November 27, 2026" },
      calls: 9,
      headline: "2 events require review",
      available: false,
    },
    {
      ...team,
      id: "custom-unavailable",
      title: "Custom · price objections",
      cadence: "custom",
      period: { start: "2026-11-01", end: "2026-11-25", label: "November 1–25, 2026" },
      calls: null,
      headline: "What follows a price reaction",
      coverageLine: "19 situations",
      available: false,
    },
  ];
}
