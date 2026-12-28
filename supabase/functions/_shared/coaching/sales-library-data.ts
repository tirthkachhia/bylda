import { eligibilityCue, technicalCue, specialistCue } from "./sales-methods.ts";
import type { SalesMethod } from "./sales-methods.ts";

export const libraryRevision = "bylda-library-2026-12-v4";
// Older clients must hide this receipt rather than display the general
// eligibility drill, which can suggest another question.
export const verificationRevision = libraryRevision + "-verify";
export const verificationOnly = {
  title: "Verify the rule the buyer raised",
  drill:
    "For your own review, write down the rule the buyer raised and the facts already supplied. Mark the answer unverified until you can check an authoritative source.",
  check: "Keep the declined option out of the answer. Separate confirmed facts from assumptions.",
  guardrail: "No additional questions, outreach, eligibility decisions or promises.",
};
export type LibrarySource = {
  id: string;
  title: string;
  creator: string;
  url: string;
  type: "book" | "course" | "framework" | "research";
  description: string;
};
export type LibraryEntry = {
  id: string;
  title: string;
  topic: string;
  audience: "rep" | "manager";
  sourceIds: readonly string[];
  objective: string;
  useWhen: string;
  drill: string;
  check: string;
  guardrail: string;
  methodIds: readonly SalesMethod["id"][];
  searchTerms?: readonly string[];
  cue?: RegExp;
  /** Prefer an explicit comparison or document review over a broad category. */
  specificCue?: boolean;
  excludeCue?: RegExp;
  promptHint?: string;
};

const acq = "https://www.acquisition.com";
function course(id: string, title: string, path: string, description: string): LibrarySource {
  return {
    id,
    title,
    creator: "Alex Hormozi · Acquisition.com",
    url: acq + path,
    type: "course",
    description,
  };
}
export const librarySources: readonly LibrarySource[] = [
  course(
    "acq-offers",
    "$100M Offers",
    "/training/offers",
    "Offer design, positioning, pricing and terms.",
  ),
  course(
    "acq-value",
    "The Value Equation",
    "/training/offers4",
    "Perceived results, confidence, wait time and effort.",
  ),
  course(
    "acq-leads",
    "$100M Leads",
    "/training/leads",
    "Sources of demand and ways to test acquisition.",
  ),
  course("acq-outreach", "Cold Outreach", "/training/leads7", "Direct outreach to a new prospect."),
  course(
    "acq-referrals",
    "Customer Referrals",
    "/training/leads11",
    "Earning and asking for referrals.",
  ),
  course(
    "acq-money",
    "$100M Money Models",
    "/training/money/ten-years-ten-minutes",
    "Overview of the public offer sequence and its individual plays.",
  ),
  course(
    "acq-attraction",
    "Attraction Offers",
    "/training/money/attraction-offers",
    "Entry offers and paid conversion.",
  ),
  course(
    "acq-upsell",
    "Upsell Offers",
    "/training/money/upsell-offers",
    "Follow-on offers after an initial purchase.",
  ),
  course(
    "acq-downsell",
    "Downsell Offers",
    "/training/money/downsells",
    "Alternative payment, evaluation or scope structures.",
  ),
  course(
    "acq-continuity",
    "Continuity Offers",
    "/training/money/continuity-offers",
    "Recurring-value offers and commitment structures.",
  ),
  course(
    "acq-teams",
    "$100M Sales Teams",
    "/guides/how-to-build-a-sales-team",
    "Public teaching on sales strategy, recruiting, ramp and coaching.",
  ),
  course(
    "acq-scale",
    "The Scaling Roadmap",
    "/training/scalingstart",
    "Matching operating priorities to a business's stage and constraint.",
  ),
  {
    id: "huthwaite-spin",
    title: "SPIN Selling",
    creator: "Neil Rackham · Huthwaite International",
    url: "https://www.huthwaiteinternational.com/spin-methodology",
    type: "book",
    description:
      "Research-led framework for eliciting a situation, problem, consequence and desired benefit.",
  },
  {
    id: "prh-challenger",
    title: "The Challenger Sale",
    creator: "Matthew Dixon and Brent Adamson · Penguin Random House",
    url: "https://www.penguinrandomhouse.com/books/309666/the-challenger-sale-by-matthew-dixon/9781591844358/",
    type: "book",
    description: "Commercial insight, buyer-specific relevance and deal progress in complex sales.",
  },
  {
    id: "sandler-system",
    title: "The Sandler Selling System",
    creator: "Sandler",
    url: "https://sandler.com/sandler-selling-system/",
    type: "framework",
    description: "Call expectations, business problem, investment, decision and mutual agreement.",
  },
  {
    id: "black-swan",
    title: "Never Split the Difference",
    creator: "Chris Voss with Tahl Raz · The Black Swan Group",
    url: "https://www.blackswanltd.com/never-split-the-difference",
    type: "book",
    description: "Listening and negotiation techniques for difficult conversations.",
  },
  {
    id: "meddpicc",
    title: "MEDDPICC",
    creator: "MEDDICC",
    url: "https://meddicc.com/meddpicc-sales-methodology-and-process",
    type: "framework",
    description:
      "Enterprise qualification, including buying roles, criteria, decision and paper processes.",
  },
  {
    id: "prh-jolt",
    title: "The JOLT Effect",
    creator: "Matthew Dixon and Ted McKenna · Penguin Random House",
    url: "https://www.penguinrandomhouse.com/books/697165/the-jolt-effect-by-matthew-dixon-and-ted-mckenna/9780593538104/",
    type: "book",
    description:
      "How active buyers can stall when the choice or perceived responsibility feels difficult.",
  },
  {
    id: "wiley-prospecting",
    title: "Fanatical Prospecting",
    creator: "Jeb Blount · Wiley",
    url: "https://onlinelibrary.wiley.com/book/10.1002/9781119176305",
    type: "book",
    description:
      "Planning consistent outreach and using more than one appropriate prospecting channel.",
  },
  {
    id: "wiley-coaching",
    title: "Does Coaching Matter?",
    creator: "Jason Dahling and colleagues · Personnel Psychology",
    url: "https://onlinelibrary.wiley.com/doi/abs/10.1111/peps.12123",
    type: "research",
    description:
      "Observational study of manager coaching skill, frequency and sales goal attainment.",
  },
  course(
    "acq-closing",
    "How to Close a Sale & Handle Objections",
    "/guides/how-to-close-a-sale",
    "Public examples of exploring objections and comparing the whole service.",
  ),
  course(
    "acq-growth-case",
    "How to Grow a Business",
    "/guides/how-to-grow-a-business",
    "An individual case about bottlenecks, pricing and response times.",
  ),
  course(
    "acq-creative",
    "Paid Ads Playbook",
    "/training/leads8",
    "Targeting, the promise in creative and the action on the landing page.",
  ),
  course(
    "acq-content",
    "Mozi Media Content Method",
    "/training/leads5",
    "Audience fit, opening lines and useful content.",
  ),

  {
    id: "pro-yes",
    title: "Getting to Yes",
    creator: "Roger Fisher, William Ury and Bruce Patton",
    type: "book",
    url: "https://www.pon.harvard.edu/shop/getting-to-yes-negotiating-agreement-without-giving-in/",
    description: "Negotiation guidance on identifying underlying interests and evaluating options.",
  },
  {
    id: "pro-interests",
    title: "Principled Negotiation",
    creator: "Program on Negotiation at Harvard Law School",
    type: "framework",
    url: "https://www.pon.harvard.edu/daily/negotiation-skills-daily/principled-negotiation-focus-interests-create-value/",
    description: "Use shared criteria to compare options against what the parties care about.",
  },
  {
    id: "pro-process",
    title: "Decision Process",
    creator: "MEDDICC",
    type: "framework",
    url: "https://meddicc.com/what-is-meddpicc/decision-process",
    description: "Separate technical evaluation from the steps required for business approval.",
  },
  {
    id: "pro-coach",
    title: "The Coaching Habit",
    creator: "Michael Bungay Stanier · Box of Crayons",
    type: "book",
    url: "https://boxofcrayons.com/the-coaching-habit/",
    description:
      "Use curiosity and listening to help someone identify the obstacle before giving advice.",
  },
  {
    id: "keenan-gap",
    title: "Gap Selling",
    creator: "Keenan · A Sales Growth Company",
    type: "book",
    url: "https://salesgrowth.com/gap-selling-book/",
    description:
      "Problem-centered discovery that compares a verified current situation with a buyer-defined future state.",
  },
  {
    id: "weinberg-new-sales",
    title: "New Sales. Simplified.",
    creator: "Mike Weinberg",
    type: "book",
    url: "https://mikeweinberg.com/new-sales-simplified/",
    description:
      "Target account selection, a clear sales story and an organized prospecting approach.",
  },
  {
    id: "wiley-acceleration",
    title: "The Sales Acceleration Formula",
    creator: "Mark Roberge · Wiley",
    type: "book",
    url: "https://www.wiley.com/en-us/the-sales-acceleration-formula-using-data-technology-and-inbound-selling-to-go-from-%240-to-%24100-million-p-9781119047179",
    description:
      "Using operational data to improve hiring, training, management and demand generation.",
  },
  {
    id: "rosen-champions",
    title: "Coaching Salespeople into Sales Champions",
    creator: "Keith Rosen",
    type: "book",
    url: "https://keithrosen.com/sales-coaching-book/",
    description:
      "Manager coaching practices that help the rep find a problem and commit to an action.",
  },
  {
    id: "prh-challenger-customer",
    title: "The Challenger Customer",
    creator: "Brent Adamson, Matthew Dixon, Pat Spenner and Nick Toman · Penguin Random House",
    type: "book",
    url: "https://penguinrandomhousehighereducation.com/book/?isbn=9781591848158",
    description: "How internal disagreement and consensus affect complex buying groups.",
  },
  {
    id: "fc-helping-clients",
    title: "Let's Get Real or Let's Not Play",
    creator: "Mahan Khalsa and Randy Illig · FranklinCovey",
    type: "book",
    url: "https://ir.franklincovey.com/news-releases/news-release-details/sales-challenges-any-economy-addressed-new-book-franklincovey",
    description:
      "Collaborative selling built around verified needs and decisions that make sense to both parties.",
  },
  {
    id: "korn-ferry-complex",
    title: "How Sellers Can Close Deals in an Economic Downturn",
    creator: "Korn Ferry",
    type: "framework",
    url: "https://www.kornferry.com/insights/featured-topics/sales-transformation/how-sellers-can-close-deals-in-an-economic-downturn",
    description:
      "Deal review questions about what changes for the customer and how decisions will be made.",
  },
  course(
    "acq-roadmap-stages",
    "Sales and customer service by growth stage",
    "/training/context",
    "Public examples of lead nurture, renewal work and marketing-to-sales alignment.",
  ),
  course(
    "acq-money-design",
    "Design a Money Model",
    "/training/money/make-your-money-model",
    "Public guidance on staged pricing and linking offer design with delivery capacity.",
  ),
  course(
    "acq-core-four",
    "Core Four and Lead Getters",
    "/training/leads17",
    "Public recap of outreach, content, ads, and the people who can help attract leads.",
  ),
  course(
    "acq-lead-agencies",
    "Agencies",
    "/training/leads13",
    "Learning how an external provider runs an acquisition channel.",
  ),
  course(
    "acq-lead-affiliates",
    "Affiliate Playbook",
    "/training/leads14",
    "Qualifying partners and monitoring the quality of their referrals.",
  ),
  course(
    "acq-open-to-goal",
    "Open to Goal",
    "/training/leads15",
    "Dedicated testing and repeatable acquisition work.",
  ),
  {
    id: "acq-team-kit",
    title: "Sales Team Scaling Kit",
    creator: "Alex Hormozi · Acquisition.com",
    url: "https://lp.acquisition.com/sales-team-scaling-kit",
    type: "course",
    description: "Public outline of sales hiring capacity, incentives and the manager's role.",
  },
  {
    id: "miller-heiman-strategic",
    title: "The New Strategic Selling",
    creator: "Robert B. Miller, Stephen E. Heiman and Tad Tuleja · Hachette",
    url: "https://www.hachettebookgroup.com/titles/robert-b-miller/the-new-strategic-selling/9780446548786/",
    type: "book",
    description: "Complex decision roles, the buying process and mutual fit.",
  },
  {
    id: "rackham-major-account",
    title: "Major Account Sales Strategy",
    creator: "Neil Rackham · McGraw Hill",
    url: "https://www.mheducation.com/highered/mhp/product/major-account-sales-strategy-pb.html",
    type: "book",
    description: "Adapting sales work to the customer's decision process, including negotiation.",
  },
  {
    id: "jordan-vazzana-management",
    title: "Cracking the Sales Management Code",
    creator: "Jason Jordan and Michelle Vazzana · McGraw Hill",
    url: "https://www.mheducation.com/highered/mhp/product/cracking-sales-management-code-secrets-measuring-managing-sales-performance.html",
    type: "book",
    description: "Separate coachable activities, sales objectives and business results.",
  },
  {
    id: "bartlett-sales-coach",
    title: "The Sales Coach's Playbook",
    creator: "Bill Bartlett · Sandler",
    url: "https://sandler.com/sandler-books/coaching/",
    type: "book",
    description: "Adapt sales coaching to the rep and the situation.",
  },
];

type Drill = Pick<
  LibraryEntry,
  "id" | "title" | "objective" | "useWhen" | "drill" | "check" | "guardrail" | "searchTerms"
>;
type LiveCue = Pick<
  LibraryEntry,
  "methodIds" | "cue" | "promptHint" | "specificCue" | "excludeCue"
> & {
  cue: RegExp;
  promptHint: string;
};

function manager(topic: string, sourceIds: readonly string[], drills: Drill[]): LibraryEntry[] {
  return drills.map((drill) => ({
    ...drill,
    topic,
    sourceIds,
    audience: "manager",
    methodIds: [],
  }));
}
function rep(
  topic: string,
  sourceIds: readonly string[],
  drills: (Drill & LiveCue)[],
): LibraryEntry[] {
  return drills.map((drill) => ({ ...drill, topic, sourceIds, audience: "rep" }));
}

const noPendingApproval =
  /\b(?:(?:no one|nobody) (?:needs to|has to) (?:approve|sign off)|(?:approval|sign[ -]off) (?:is )?(?:complete|unnecessary|not (?:needed|required))|(?:already|previously) (?:approved|signed off)|(?:approved|signed off) (?:this |it )?(?:yesterday|last (?:week|month|year)))\b/i;
// Both impact drills require an actual problem. A missed call or a
// negated incident alone does not establish an operational consequence.
const noIncident =
  /\b(?:missed (?:your|the|a|our) (?:phone )?call|no (?:delay\w*|rework)|(?:never|haven['’]t|have not|has not|hasn['’]t) (?:been )?(?:late|missed)|(?:didn['’]t|did not) (?:miss|pick|have to redo|forget))\b/i;

export const libraryEntries: readonly LibraryEntry[] = [
  {
    id: "pro-eligibility-check",
    title: "Clarify which requirement applies",
    audience: "rep",
    topic: "Eligibility and requirements",
    sourceIds: ["huthwaite-spin", "fc-helping-clients"],
    methodIds: ["eligibility"],
    specificCue: true,
    cue: eligibilityCue,
    excludeCue:
      /\b(?:already (?:know|verified|confirmed)|do not qualify|don['’]t qualify|not eligible|no longer eligible|already eligible)\b/i,
    objective: "Separate a buyer's question from a verified eligibility decision.",
    useWhen: "A buyer asks whether a requirement, exception or benefit applies to their situation.",
    drill:
      "Name the rule they are asking about. Ask for one missing fact that would help the right person check it. Reuse facts already supplied.",
    check: "Can the buyer tell what is known, what needs verification and who can verify it?",
    guardrail:
      "Avoid legal, tax or benefits conclusions, private employee details and invented deadlines.",
    promptHint:
      "Restate the applicability question and clarify one missing fact without deciding eligibility. If already supplied, explain what needs checking.",
  },
  {
    id: "pro-technical-clarification",
    title: "Verify one technical requirement",
    audience: "rep",
    topic: "Technical fit",
    sourceIds: ["keenan-gap", "huthwaite-spin"],
    methodIds: ["technical"],
    specificCue: true,
    cue: technicalCue,
    excludeCue:
      /\b(?:no longer|stopped|don['’]t|do not|never) (?:need to |have to )?(?:print|sync|export|import|integrate|use|support)\w*\b/i,
    objective: "Turn a capability question into one testable requirement.",
    useWhen: "The buyer asks if a specific task or connection will work.",
    drill:
      "Repeat the task in the buyer's words. Identify the source and required result. Ask only for the missing side, then describe how to check support.",
    check: "Would someone else know what to test before promising a fit?",
    guardrail:
      "A requested capability is unconfirmed until verified. Avoid assuming a product name, configuration or integration.",
    promptHint:
      "Preserve the exact task. Clarify one unresolved dependency or identify the test needed before confirming support.",
  },
  {
    id: "pro-specialist-handoff",
    title: "Hand off an unanswered question",
    audience: "rep",
    topic: "Specialist handoffs",
    sourceIds: ["pro-process", "fc-helping-clients"],
    methodIds: ["specialist"],
    specificCue: true,
    cue: specialistCue,
    excludeCue:
      /\b(?:already (?:spoke|talked|received)|no need for|do not need|don['’]t need|without) (?:to |a |the )?specialist\b/i,
    objective:
      "Pass the unresolved question to the right person without making the buyer repeat it.",
    useWhen: "A buyer needs a specialist answer or requests a verified response.",
    drill:
      "Write the unresolved question for the specialist. Include what the buyer already provided and who needs the answer. Confirm the handoff only with permission.",
    check: "Will the recipient know the exact question and the buyer's contact limits?",
    guardrail:
      "Keep the agreed timing and channel. Do not promise a response, decide eligibility or treat a proposed introduction as booked.",
    promptHint:
      "Summarize the unresolved question for the specialist. Respect existing channel and timing. Never promise a reply or introduce a new meeting without agreement.",
  },

  ...rep(
    "Offer design",
    ["acq-offers", "acq-value"],
    [
      {
        id: "acq-time-to-result",
        title: "Understand the first useful result",
        objective: "Connect the buyer's timeline to the first outcome they can check.",
        useWhen: "The buyer asks about time to launch or see results.",
        drill:
          "Ask what they would need working by the stated date. Separate that part from the full rollout.",
        check: "Did the rep establish what needs to happen by the deadline?",
        guardrail: "Only repeat rollout commitments listed in the approved offer.",
        methodIds: ["fit", "transition"],
        cue: /\b(?:how (?:long|soon) (?:would|does|will)[^.!?]{0,65}\b(?:launch|implement\w*|go live|set up|setup|see results|onboard\w*|rollout)|time to (?:launch|implement|see results)|go live by|rollout deadline)\b/i,
        promptHint:
          "Use the buyer's deadline to ask which part must work first. Leave dates and performance commitments for verified information.",
      },
      {
        id: "acq-proof-fit",
        title: "Ask what would count as proof",
        objective: "Identify the evidence needed for this buyer's decision.",
        useWhen: "The buyer asks for evidence, references or examples from a similar team.",
        drill:
          "Ask whether they need a live workflow, a comparable example or an approved reference.",
        check: "Did the rep identify what evidence the buyer can actually review?",
        guardrail: "Respect reference consent and never create case studies or ROI claims.",
        methodIds: ["fit", "information", "reflect"],
        cue: /\b(?:case stud(?:y|ies)|customer references?|show me proof|proof that it works|other customers like us)\b/i,
        excludeCue:
          /\b(?:no need for|already (?:have|saw|read)|(?:I|we)(?:['’]ve| have)? (?:read|saw|reviewed)|don['’]t need|do not need|without)\b[^.!?]{0,40}\b(?:case stud\w*|references?|proof)\b/i,
        promptHint:
          "Ask which kind of evidence would help evaluate the stated risk. Avoid promising references, measured results or access unless approved.",
      },
      {
        id: "acq-effort",
        excludeCue:
          /\b(?:don['’]t have to|do not have to|no need to|won['’]t have to|no longer need to) (?:retrain|migrate|switch|move)\b/i,
        title: "Find the work the buyer would have to take on",
        objective: "Surface the specific adoption burden before proposing a solution.",
        useWhen: "The buyer raises training, staffing, setup or migration effort.",
        drill:
          "Pick one task from their concern and ask who would do it and where time is tightest.",
        check: "Did the buyer name one adoption cost in their own terms?",
        guardrail: "Keep internal effort estimates and implementation commitments conditional.",
        methodIds: ["transition", "workflow", "fit"],
        cue: /\b(?:retrain (?:everyone|the team)|setup effort|too much work to (?:switch|move)|migrate (?:the|our) data|training time)\b/i,
        promptHint:
          "Clarify which part of setup would take time for their team, and who would handle that part.",
      },
    ],
  ),
  ...manager(
    "Offer design",
    ["acq-offers"],
    [
      {
        id: "acq-pick-market",
        title: "Identify the customer group with a repeatable problem",
        objective:
          "Find where the business problem, willingness to evaluate and ability to deliver overlap.",
        useWhen: "Demand is scattered across segments or lead quality varies by source.",
        drill:
          "Sort reviewed calls by industry, stated trigger, role and decision path. Compare recurring problems and delivery requirements.",
        check: "Could someone explain which segment to prioritize using verified examples?",
        guardrail: "Use confirmed account context. Unknown buyer fit stays unknown.",
      },
      {
        id: "acq-price-value",
        searchTerms: ["Pricing Playbook"],
        title: "Connect price to a known outcome",
        objective: "Show the customer how to evaluate a price without inventing a return.",
        useWhen:
          "Call reviews repeatedly show that the team quotes a figure before understanding scope.",
        drill:
          "Collect five price questions and have reps answer each from the approved sheet, then ask what the buyer uses to judge fit.",
        check: "Did the rep state the correct price basis and check one relevant scope detail?",
        guardrail:
          "Use published or approved terms and include dependencies the buyer needs to understand.",
      },
      {
        id: "acq-package",
        title: "Design the package around buying obstacles",
        objective: "Remove an observed barrier by changing what the buyer receives or does.",
        useWhen:
          "A recurring evaluation, setup or adoption obstacle appears across distinct accounts.",
        drill:
          "Choose one obstacle from call evidence, propose a deliverable that removes it, and have operations confirm it can be fulfilled.",
        check: "Does the package change address the recorded obstacle?",
        guardrail:
          "Review fulfillment cost and approval before introducing any revised offer in a call.",
      },
      {
        id: "acq-bonus",
        title: "Give add-ons a purpose",
        objective: "Keep supplementary features tied to a practical barrier.",
        useWhen:
          "Reps read a long feature list and the buyer remains uncertain about the original need.",
        drill: "For each add-on, describe the buyer's problem it solves and when to leave it out.",
        check: "Can the rep explain the add-on in one sentence using an actual buyer concern?",
        guardrail: "Keep optional benefits, eligibility and limitations clear.",
      },
      {
        id: "acq-guarantees",
        title: "State the risk terms accurately",
        objective: "Clarify what is covered, for whom, and how a claim would be reviewed.",
        useWhen: "Buyers repeatedly ask who carries the risk if rollout or evaluation fails.",
        drill:
          "Practice explaining the approved coverage and exclusions, then invite the buyer to confirm which risk they need addressed.",
        check: "Could the buyer describe the conditions before deciding?",
        guardrail: "Do not create outcome guarantees or change written conditions in conversation.",
      },
      {
        id: "acq-real-urgency",
        title: "Use the buyer's actual timing constraint",
        objective: "Make timing relevant to the customer's decision.",
        useWhen: "The team cites urgency without a buyer deadline or verified supply limit.",
        drill:
          "Separate the date the buyer wants from the date a documented offer expires. Rehearse what to say when neither is known.",
        check: "Did the rep disclose the real reason for any date?",
        guardrail: "Any availability, price expiry or capacity limit must be verifiable.",
      },
      {
        id: "acq-name",
        title: "Make the offer name explain the job",
        objective: "Help a buyer recognize what they would actually get.",
        useWhen: "Buyers volunteer that the name or package is confusing.",
        drill:
          "Have two reps describe the audience, deliverable and scope of the offer without using the product name. Compare their answers.",
        check: "Can a new buyer infer the purpose of the offer from the name and description?",
        guardrail: "Keep measurable claims out of the name unless the terms support them.",
      },
    ],
  ),
  ...rep(
    "Lead development",
    ["acq-outreach", "acq-leads"],
    [
      {
        id: "acq-origin-check",
        title: "Disclose why you’re reaching out",
        objective: "Resolve uncertainty about who is calling and why.",
        useWhen: "The buyer directly asks who is calling, why, or how their details were obtained.",
        drill:
          "State your identity, the verified source when available, and a clear way to decline the conversation.",
        check: "Did the rep explain the actual reason for contact and respect the answer?",
        guardrail: "Never imply a mutual contact, prior inquiry or permission without evidence.",
        methodIds: ["purpose"],
        cue: /\b(?:why are you calling|who is (?:this|calling)|where did you get (?:my|our) (?:number|details)|how did you get (?:my|our) number)\b/i,
        promptHint:
          "Answer why the rep is calling and check permission in one line. Mention the contact source only if it is explicitly verified.",
      },
    ],
  ),
  ...manager(
    "Lead development",
    ["acq-leads"],
    [
      {
        id: "acq-lead-intent",
        title: "Separate reach from expressed intent",
        objective: "Distinguish an identifiable contact from a person who has requested help.",
        useWhen: "Outbound, event lists and inbound requests run through the same funnel.",
        drill:
          "Tag the verified contact source and the buyer's own initial purpose. Review conversion separately by origin.",
        check: "Do lead reports preserve the denominator for each source and stage?",
        guardrail:
          "Being reachable, submitting a form or receiving a resource is not consent to every channel.",
      },
      {
        id: "acq-lead-magnet",
        title: "Deliver the thing the buyer asked for",
        objective: "Provide the promised resource and learn if further help is welcome.",
        useWhen: "A checklist, tool or guide brought the lead into the funnel.",
        drill:
          "Practice handing over the tool, asking one optional relevance question and closing cleanly if no further help is wanted.",
        check: "Was the requested resource delivered free of unexpected requirements?",
        guardrail: "No surprise sales step or consent requirement after a direct resource request.",
      },
      {
        id: "acq-early-buyers",
        title: "Learn from early customers before scaling",
        objective: "Confirm the initial use case and fulfillment assumptions.",
        useWhen: "The team is validating a new offer or segment.",
        drill:
          "Review early buyer language against fulfillment notes. Pick one change to packaging or qualification that the team can test.",
        check: "Can the team name the evidence for the change and what would disprove it?",
        guardrail: "Label early records anecdotal when volume is low.",
      },
      {
        id: "acq-content",
        title: "Check that the content matches the offer",
        objective: "Avoid generating calls that are about a different problem.",
        useWhen: "Prospects reference a post, event or ad that set a different expectation.",
        drill:
          "Pair the acquisition asset with the first call. Ask a reviewer to identify the gap between the promise and delivered scope.",
        check: "Was the expectation traceable to a real asset and corrected with the buyer?",
        guardrail: "Keep offer details consistent across the funnel.",
      },
      {
        id: "acq-ad-quality",
        title: "Review paid leads by fit as well as volume",
        objective: "Tie acquisition choices to verified progress.",
        useWhen: "A campaign increases calls but the stage progression or close rate deteriorates.",
        drill:
          "Compare one traffic cohort at a time using qualified conversations, accepted next steps and verified outcomes.",
        check: "Does the cohort comparison preserve source mix and observation windows?",
        guardrail:
          "Exclude ambiguous attribution and keep closed CRM outcomes separate from call states.",
      },
      {
        id: "acq-acquisition-test",
        title: "Change one acquisition variable at a time",
        objective:
          "Learn whether volume, execution or channel choice is the current limiting factor.",
        useWhen: "Several acquisition experiments compete for the same attention or budget.",
        drill:
          "Write the planned change, audience, denominator and success condition. Freeze the other variables through the review window.",
        check: "Can the team trace an observed difference to a clearly described test?",
        guardrail: "Competing shifts in time, team or lead mix remain plausible explanations.",
      },
      {
        id: "acq-partners",
        title: "Set expectations with everyone who sources leads",
        objective: "Protect quality and buyer trust across staff, agencies and affiliates.",
        useWhen: "A partner sources an increasing share of new calls.",
        drill:
          "Trace three handoffs from source to first buyer conversation and identify any missing consent or expectation fields.",
        check: "Does the rep know the source and contact limits before outreach?",
        guardrail: "Keep contact permission and partner compensation terms explicit.",
      },
    ],
  ),
  ...manager(
    "Lead development",
    ["acq-referrals"],
    [
      {
        id: "acq-referral",
        title: "Make a referral easy to decline",
        objective: "Ask for an introduction only when it is relevant and welcome.",
        useWhen: "A customer has independently indicated that the service delivered value.",
        drill:
          "Practice asking the customer whether they want to introduce someone and how they prefer to handle it.",
        check: "Did both sides retain control over what contact details are shared?",
        guardrail: "An introduction is not a subscription to outbound contact.",
      },
    ],
  ),
  ...manager(
    "Entry offers",
    ["acq-attraction", "acq-money"],
    [
      {
        id: "acq-earned-credit",
        title: "Explain an earned credit or refund",
        objective: "Make any completion conditions and recovery path easy to check.",
        useWhen:
          "The team offers a clearly documented refund or credit linked to a defined activity.",
        drill:
          "Have a buyer repeat when they pay, what counts toward eligibility and how they would request the credit.",
        check: "Can the buyer distinguish paying now from qualifying for a later refund?",
        guardrail: "Never imply a cash refund when only account credit is approved.",
      },
      {
        id: "acq-giveaway",
        title: "Separate a prize entry from an offer",
        objective: "Avoid confusing promotional participation with a purchase decision.",
        useWhen: "A prospect first engaged through a prize or promotion.",
        drill:
          "Write a handoff that states exactly what the prospect entered and asks whether they are interested in a separate conversation.",
        check: "Are contest participation and sales permission recorded separately?",
        guardrail: "Use reviewed promotional terms and respect the buyer's contact preference.",
      },
      {
        id: "acq-entry-option",
        title: "Compare a genuine entry option with the expanded offer",
        objective: "Give buyers a useful comparison against their stated needs.",
        useWhen: "An advertised lower-cost option and a fuller product are both available.",
        drill:
          "Ask the rep to explain who should use the entry version, what they receive, and when the larger option would help.",
        check: "Could the buyer still purchase the advertised option as described?",
        guardrail: "No unavailable alternative, bait-and-switch or distorted price anchor.",
      },
      {
        id: "acq-bundle-quantity",
        title: "Explain what a purchase includes",
        objective: "Make base items, included extras and any restrictions clear.",
        useWhen: "An approved bundle includes extra units or services with a purchase.",
        drill:
          "Use two quotes, one eligible and one ineligible. Ask the rep to identify what the buyer pays and receives.",
        check: "Could the buyer reconstruct the total and the conditions?",
        guardrail: "Avoid calling something free when a hidden required cost applies.",
      },
      {
        id: "acq-pay-timing",
        title: "Compare payment dates and total cost",
        objective: "Make the economic tradeoff of paying earlier or later explicit.",
        useWhen: "The buyer asks to compare documented payment schedules.",
        drill:
          "Explain each option using total cost, dates, what changes and whether the buyer can wait.",
        check: "Did the rep disclose the full cost and the actual decision date?",
        guardrail: "Offer only approved terms, and avoid surprise renewal or financing conditions.",
      },
      {
        id: "acq-try-value",
        title: "Offer a useful sample before discussing a purchase",
        objective: "Let a prospective buyer evaluate fit directly.",
        useWhen: "There is a free approved sample that can be delivered independently of a sale.",
        drill:
          "Choose a sample that answers the buyer's question and write a separate opt-in next step.",
        check: "Can the buyer use or leave the sample without committing?",
        guardrail: "Separate resource use from paid enrollment and contact permission.",
      },
    ],
  ),
  ...manager(
    "Offer expansion",
    ["acq-upsell", "acq-money"],
    [
      {
        id: "acq-next-problem",
        title: "Address the next need when it appears",
        objective: "Recommend an optional follow-on only after the buyer has a use for it.",
        useWhen:
          "An existing customer can identify a specific need the original plan does not address.",
        drill:
          "Listen for the new problem. Explain the added scope and ask whether they want to evaluate it.",
        check: "Does the suggested option solve a problem the customer described?",
        guardrail: "Protect the value already promised in the first purchase.",
      },
      {
        id: "acq-menu-fit",
        title: "Remove options the buyer doesn't need",
        objective: "Reduce the number of alternatives to the choices that fit.",
        useWhen: "A buyer is comparing several legitimate approved options.",
        drill:
          "Use their constraints to eliminate an unsuitable choice and explain what makes the remaining choices different.",
        check: "Did the rep connect each recommendation to a declared constraint?",
        guardrail: "Explain tradeoffs even when the lowest-cost option fits best.",
      },
      {
        id: "acq-compare-tier",
        title: "Compare tiers by what changes",
        objective: "Explain why the higher tier costs more or when it adds no value.",
        useWhen: "A buyer asks the difference between approved service levels.",
        drill:
          "Give the same price unit for both options and state one meaningful difference and one boundary.",
        check: "Could the buyer compare the options without being steered by presentation alone?",
        guardrail: "Use buying options and prices the team can actually honor.",
      },
      {
        id: "acq-rollover",
        title: "Show exactly how an earlier payment is credited",
        objective: "Let buyers understand upgrade or continuation credit without confusion.",
        useWhen: "An approved contract allows a prior purchase to offset a new one.",
        drill:
          "Use an approved example to reconcile original charge, credited amount, expiry and new balance.",
        check: "Does the buyer understand what happens to the earlier purchase and its terms?",
        guardrail: "Never invent an eligibility window or agree to retroactive credit.",
      },
    ],
  ),
  ...manager(
    "Offer alternatives",
    ["acq-downsell", "acq-money"],
    [
      {
        id: "acq-payment-alternative",
        title: "Distinguish timing from affordability",
        objective: "Understand which constraint prevents the buyer from proceeding.",
        useWhen: "A buyer explicitly remains open and asks about payment timing or budget.",
        drill:
          "Clarify whether the obstacle is the amount, a payment date or approval. Explain a different schedule only if approved.",
        check: "Did the rep confirm the constraint before discussing an alternative?",
        guardrail: "Keep the total cost and terms visible. Treat a decline as a boundary.",
      },
      {
        id: "acq-trial-expectations",
        title: "Make a trial's terms and exit plain",
        objective: "Set evaluation criteria and clear cancellation expectations before enrollment.",
        useWhen: "A buyer asks to test an approved service before deciding.",
        drill:
          "Explain what success looks like, when the trial ends and what triggers a charge. Ask the buyer to choose whether to proceed.",
        check:
          "Could the buyer accurately describe charges, notice requirements and how to end their trial?",
        guardrail:
          "Surprise fees and accidental enrollment are incompatible with an informed evaluation.",
      },
      {
        id: "acq-scope-alternative",
        title: "Reduce scope with the buyer’s agreement",
        objective: "Find a smaller offer that still solves the required job.",
        useWhen: "A buyer wants a reduced scope and identifies the parts they can defer.",
        drill:
          "Show which capabilities remain and which are removed. Ask whether the essential outcome still looks achievable.",
        check: "Did the rep explain what the buyer would lose with a smaller option?",
        guardrail: "Do not represent a smaller package as delivering the same scope.",
      },
    ],
  ),
  ...manager(
    "Recurring offers",
    ["acq-continuity", "acq-money"],
    [
      {
        id: "acq-recurring-value",
        title: "Prove what remains valuable after the first month",
        objective: "Tie recurring use to an ongoing customer need.",
        useWhen: "The initial promotion generates signups but the recurring benefit is unclear.",
        drill:
          "Ask an existing customer which outcome recurs, how they notice it and what would make it no longer worth paying for.",
        check: "Does the buyer know what they receive beyond any introductory benefit?",
        guardrail: "Explain renewal, scope and cancellation before commitment.",
      },
      {
        id: "acq-recurring-price",
        title: "Show promotional and regular subscription prices together",
        objective: "Prevent confusion about what changes and when.",
        useWhen:
          "A documented introductory discount applies for only part of a recurring agreement.",
        drill:
          "Draw a short payment timeline for the buyer and practice stating the date and amount of the first regular charge.",
        check: "Could the buyer reconstruct the billing schedule and minimum term?",
        guardrail: "The regular rate and exit terms should be visible alongside the discount.",
      },
      {
        id: "acq-waived-fees",
        title: "Explain the tradeoff of waiving a fee",
        objective: "Make term length and any early-exit charges understandable.",
        useWhen: "An approved offer waives a setup fee subject to a commitment.",
        drill:
          "Compare ending early with completing the term using the actual terms. Ask the buyer to describe the difference.",
        check: "Did the rep state the optional paths and the condition for any fee?",
        guardrail: "Never describe a recoverable fee as permanently waived.",
      },
    ],
  ),
  ...manager(
    "Sales team coaching",
    ["acq-teams"],
    [
      {
        id: "acq-prove-process",
        title: "Test the call process before changing the staffing",
        objective: "Separate failure of the motion from gaps in a rep’s execution.",
        useWhen: "A new segment, pricing plan or script is introduced alongside new hires.",
        drill:
          "Pilot the process with an experienced rep. Record the offer, audience and decision target before measuring the trial.",
        check: "Can the team explain what changed other than the assigned rep?",
        guardrail: "Avoid personnel decisions from a mixed or sparse sample.",
      },
      {
        id: "acq-hire-sample",
        title: "Compare candidates on the same practice call",
        objective: "Observe job-relevant listening and response skills consistently.",
        useWhen: "The team is filling a role with a repeatable call pattern.",
        drill:
          "Use a fictional buyer scenario, the same information for every candidate and an agreed behavior rubric.",
        check: "Can reviewers cite comparable observed behavior for each rating?",
        guardrail:
          "Keep real customer data out of recruiting exercises and provide an accessible format.",
      },
      {
        id: "acq-ramp",
        title: "Gate the ramp on demonstrated skills",
        objective: "Give new reps actionable feedback before they handle a full workload.",
        useWhen: "A new rep is learning a defined sales motion.",
        drill:
          "Use observation, practice and a supervised call. Require a demonstrated answer to one representative problem before increasing volume.",
        check: "Did the rep practice the target skill and demonstrate it on a later call?",
        guardrail: "Use reviewed samples and human judgment. A model rating alone is insufficient.",
      },
      {
        id: "acq-review-one",
        title: "Coach one behavior with one example",
        objective: "Turn a metric gap into a specific exercise that a rep can practice.",
        useWhen: "A manager wants to coach a recurring weakness across several verified calls.",
        drill:
          "Select two cited examples, explain one move, practice it and check for the same behavior on subsequent eligible calls.",
        check: "Can the rep restate the move and identify when it applies?",
        guardrail: "Keep outcomes separate from quality of the isolated behavior.",
      },
      {
        id: "acq-huddle",
        title: "Separate huddles, deal reviews and coaching",
        objective: "Give each manager routine a clear purpose.",
        useWhen: "Activity targets, live deals and skill feedback are getting mixed together.",
        drill:
          "Use the morning discussion for obstacles, a pipeline review for evidence of deal progress, and a short one-on-one for skill practice.",
        check: "Did every meeting produce a clear owner, action or exercise?",
        guardrail: "Show only the call details each attendee is authorized to see.",
      },
      {
        id: "acq-funnel-diagnose",
        title: "Locate the stage where qualified buyers drop off",
        objective: "Point managers toward the next behavior to observe.",
        useWhen: "Contacts, booked meetings, attended meetings and sales show different trends.",
        drill:
          "Map successive denominators by lead source. Review samples at the stage with the biggest verified gap.",
        check: "Is the coaching diagnosis supported by calls at that stage?",
        guardrail: "Treat shifts in season, segment and lead source as competing explanations.",
      },
      {
        id: "acq-role-transition",
        title: "Rehearse a clean setter-to-closer handoff",
        objective: "Help the next rep understand facts already supplied by the buyer.",
        useWhen: "The buyer will speak with a different rep next.",
        drill:
          "Write a short handoff with the buyer's own goal, one unresolved question, what was agreed, and the next owner.",
        check: "Can the new rep start without asking the buyer to repeat the entire conversation?",
        guardrail: "Preserve limits on contact, scope and who may receive the details.",
      },
    ],
  ),
  ...manager(
    "Sales operations",
    ["acq-scale"],
    [
      {
        id: "acq-scale-constraint",
        title: "Pick the next sales constraint to test",
        objective: "Focus improvement on the part of the motion that currently limits progress.",
        useWhen:
          "Several teams request more leads, faster onboarding and new scripts at the same time.",
        drill:
          "Use recent verified stage counts and a few reviewed calls to choose one constraint. Write what will be measured before making changes.",
        check: "Would the proposed experiment tell the team what to do next?",
        guardrail: "Do not label a small or biased sample as the company-wide bottleneck.",
      },
      {
        id: "acq-scale-repeatable",
        title: "Document a process another rep can reproduce",
        objective: "Reduce reliance on one person's memory or customer relationships.",
        useWhen: "Only the founder or one senior rep can reliably advance a common type of sale.",
        drill:
          "Compare examples from two reps and write down the cues, proof and boundaries they use. Rehearse with a fictional buyer.",
        check: "Can a second rep follow the method without copying private customer details?",
        guardrail: "Build flexibility into the process for lead type and buyer preferences.",
      },
    ],
  ),
  ...rep(
    "Discovery",
    ["huthwaite-spin"],
    [
      {
        id: "spin-consequence",
        title: "Ask how the stated problem affects the work",
        objective: "Let the customer describe the consequence instead of estimating it for them.",
        useWhen: "A customer names a real problem and the practical effect remains unexplored.",
        drill:
          "Refer to what already happened and ask what it delayed, interrupted or made harder.",
        check: "Did the follow-up establish a consequence in the buyer’s own words?",
        guardrail:
          "Keep the cost or magnitude unknown until the customer or source data establishes it.",
        methodIds: ["impact", "workflow"],
        excludeCue: noIncident,
        cue: /\b(?:missed (?:a|the|our) (?:delivery|deadline|appointment)|picked the wrong|had to redo|forgot to send|keeps getting delayed)\b/i,
        promptHint:
          "Reflect the specific failure and ask what the downstream effect was. Keep this to one question and leave numbers to the buyer.",
      },
    ],
  ),
  ...manager(
    "Commercial insight",
    ["prh-challenger"],
    [
      {
        id: "challenger-insight",
        title: "Offer one relevant insight with evidence",
        objective: "Help the buyer compare the status quo with a realistic alternative.",
        useWhen:
          "A discovery call has established a buyer concern and the team can support an insight that addresses it.",
        drill:
          "Present one relevant observation, explain what supports it, and invite the buyer to test whether it applies.",
        check: "Could the buyer challenge the claim and see the evidence?",
        guardrail: "No borrowed industry statistics or assumed hidden inefficiencies.",
      },
    ],
  ),
  ...rep(
    "Qualification",
    ["meddpicc", "sandler-system"],
    [
      {
        id: "qualification-decision-path",
        excludeCue: noPendingApproval,
        title: "Separate the evaluator from the decision owner",
        objective: "Ask how a decision is made without assigning authority by title.",
        useWhen: "The buyer explicitly mentions an approval or review by another person or group.",
        drill: "Ask what the approver needs to see and how the current contact wants to share it.",
        check: "Did the rep learn one next step in the actual approval process?",
        guardrail:
          "Keep roles tentative until confirmed and respect the contact's preference for introductions.",
        methodIds: ["stakeholders", "relay", "handoff"],
        cue: /\b(?:needs? to approve|has to sign off|runs? it past|run (?:it|this|that) by|decision committee|procurement needs|my manager decides|has the final say)\b/i,
        promptHint:
          "Ask what the named approver needs to see and respect the buyer's chosen handoff. Do not assume the contact owns the decision.",
      },
    ],
  ),
  ...manager(
    "Qualification",
    ["meddpicc", "sandler-system"],
    [
      {
        id: "qualification-record",
        title: "Record the evidence behind the qualification fields",
        objective:
          "Separate use case, impact, economic authority, buying criteria, approval path and procurement.",
        useWhen: "A manager is preparing a forecast for a complex deal.",
        drill:
          "For each qualification field, record the buyer's supporting words, the source date and any unresolved question. Note the status quo alongside other alternatives.",
        check:
          "Can the reviewer trace claimed decision progress to the right actor or recorded event?",
        guardrail: "Unknown roles or signed agreements remain unknown until verified.",
      },
      {
        id: "sandler-agenda",
        title: "Agree on the purpose and end of the conversation",
        objective:
          "Give the buyer an opportunity to change the meeting agenda or decline the next step.",
        useWhen: "Two parties are opening an exploratory conversation.",
        drill:
          "Agree on available time, what each party wants to learn and what each can decide today.",
        check: "Did the buyer understand the agenda and retain a real choice at the end?",
        guardrail: "Do not treat agreement to an agenda as agreement to buy.",
      },
    ],
  ),
  ...rep(
    "Negotiation",
    ["black-swan"],
    [
      {
        id: "negotiation-reflect-concern",
        excludeCue:
          /\b(?:concern|worry|issue) (?:has been|is|was) (?:already |now )?(?:resolved|addressed|settled)\b/i,
        title: "Reflect the concern and invite correction",
        objective: "Check the meaning of a buyer's uncertainty before solving it.",
        useWhen: "The buyer says the offer concerns them and has not clarified why.",
        drill:
          "In your own words, reflect one reason they actually stated. Leave room for a different explanation.",
        check: "Did the buyer have room to correct the rep’s interpretation?",
        guardrail: "Withhold guesses about feelings, intent or unstated pressure.",
        methodIds: ["reflect", "budget", "transition", "fit"],
        cue: /\b(?:what worries me|my main concern|we are worried about|our biggest concern|i'm concerned about)\b/i,
        promptHint:
          "Acknowledge the stated concern in concrete terms before asking a single clarification question. Let the buyer correct the interpretation.",
      },
    ],
  ),
  ...rep(
    "Buyer indecision",
    ["prh-jolt"],
    [
      {
        id: "decision-simplify",
        title: "Ask which choice still feels uncertain",
        objective: "Help an interested buyer narrow the question they are trying to decide.",
        useWhen:
          "The buyer wants to proceed in principle and explicitly says the options are hard to compare.",
        drill:
          "Ask for the one choice they are weighing, then compare only the approved options against that concern.",
        check: "Did the rep simplify a real decision without taking control away from the buyer?",
        guardrail: "Respect a decline, a request for information only, or a request to pause.",
        methodIds: ["fit", "information", "reflect"],
        cue: /\b(?:too many options|can't decide between|hard to choose between|not sure which option|torn between)\b/i,
        promptHint:
          "Help the buyer reduce one comparison to the decision they said is hard. Leave them free to wait or decline.",
      },
    ],
  ),
  ...manager(
    "Prospecting",
    ["wiley-prospecting"],
    [
      {
        id: "prospecting-consistency",
        title: "Track qualified conversations by channel",
        objective:
          "Give the team a sustainable rhythm and a shared definition of meaningful contact.",
        useWhen: "Reps do outreach only when active deals are nearly finished.",
        drill:
          "Plan protected time for approved channels. Compare reach, relevant replies and qualified conversations separately each week.",
        check: "Did the review distinguish activity volume from buyer interest?",
        guardrail:
          "Apply verified contact rules and respect frequency, channel and opt-out limits.",
      },
    ],
  ),
  ...manager(
    "Sales team coaching",
    ["wiley-coaching"],
    [
      {
        id: "coaching-quality",
        title: "Check whether the feedback itself is useful",
        objective:
          "Improve feedback specificity and rep understanding along with coaching cadence.",
        useWhen: "Managers record many assignments but reps struggle to act on them.",
        drill:
          "Have two managers independently pick one behavior from the same authorized call. Compare the citations, rehearse an attainable response and ask the rep to explain the difference.",
        check: "Did the feedback lead to a specific exercise the rep understood?",
        guardrail:
          "Treat the relationship between coaching and results as observational without a valid comparison.",
      },
    ],
  ),

  {
    id: "pro-workflow",
    excludeCue:
      /\b(?:no longer|stopped|don['’]t|do not) (?:use|using|do|doing|print|printing|transfer|transferring)\b[^.!?]{0,35}\b(?:spreadsheet\w*|manual\w*|checks?)\b/i,
    title: "Find the handoff",
    topic: "Discovery",
    audience: "rep",
    sourceIds: ["huthwaite-spin"],
    methodIds: ["workflow", "reflect", "fit"],
    cue: /\b(?:print(?:ing)? (?:(?:my|our|the) )?checks?|(?:use|using) for time tracking|works? hand[- ]in[- ]hand with|annual audit|audit at the end of the year|manual(?:ly)?|spreadsheet|transfer(?:red)?|integrat\w*|compatib\w*)\b/i,
    objective: "Identify one step that must keep working.",
    useWhen: "The buyer names a workflow, dependency or compatibility question.",
    drill:
      "Sketch the task in two steps. Keep the step the buyer already described and ask how the information reaches it.",
    check: "Did the reply reveal a missing input or dependency?",
    guardrail: "Do not imply compatibility or describe the process as broken.",
    promptHint:
      "Keep the buyer's stated requirement fixed. Ask about the missing handoff or dependency without assuming compatibility.",
  },
  {
    id: "pro-impact",
    title: "Let the buyer size the consequence",
    topic: "Discovery",
    audience: "rep",
    sourceIds: ["huthwaite-spin"],
    methodIds: ["impact"],
    cue: /\b(?:delay\w*|missed|late|takes hours|redo|rework)\b/i,
    excludeCue: noIncident,
    objective: "Learn whether a reported issue changes a decision.",
    useWhen: "The buyer describes a concrete delay or repeated task.",
    drill:
      "Ask what changed on the last occurrence. If nothing changed, accept that answer and end this line of questioning.",
    check: "Can you explain the consequence using the buyer's answer?",
    guardrail: "Do not invent an hourly rate, a loss or urgency.",
    promptHint:
      "Ask what happened the last time the stated issue occurred. Allow for no meaningful impact.",
  },
  {
    id: "pro-compare",
    title: "Define a fair comparison",
    topic: "Negotiation",
    audience: "rep",
    sourceIds: ["pro-yes", "pro-interests"],
    methodIds: ["budget"],
    cue: /\b(?:costs?|fees?|price|pricing|worth|value|expensive|save (?:me|us|money)|savings|come in (?:a (?:little|bit) )?lower)\b/i,
    excludeCue:
      /\b(?:(?:issue|problem|concern) (?:is|was) (?:never|not) (?:the )?(?:price|cost|pricing|fees?)|no (?:issues?|problems?|concerns?) (?:with|about) (?:the )?(?:cost|price|pricing|fees?)|(?:cost|price|pricing|fees?) (?:is|are) (?:reasonable|acceptable|fine|okay|not (?:an? )?(?:issue|problem|concern))|(?:what(?:['’]s| is)|tell me|confirm) (?:the |your )?(?:cost|price|pricing|fee)|how much (?:does|will|would) [^?.!]{0,35}cost)\b/i,
    objective: "Identify which included services matter to the buyer.",
    useWhen: "The buyer compares a cost or questions value.",
    drill:
      "Name one trade-off the buyer volunteered. Ask which part of the current arrangement should be held constant when comparing offers.",
    check: "Did you uncover a comparison criterion before asking for a number?",
    guardrail:
      "No invented rates, discounts, savings or promises. Do not ask again for a stated priority.",
    promptHint:
      "Ask which part of the cost or included service needs comparing. Preserve any support requirement already stated.",
  },
  {
    id: "pro-evaluate",
    excludeCue: noPendingApproval,
    title: "Identify the next decision",
    topic: "Enterprise qualification",
    audience: "rep",
    sourceIds: ["pro-process"],
    methodIds: ["stakeholders", "fit"],
    cue: /\b(?:committee|board|approv\w*|sign[ -]?off|technical review)\b/i,
    objective: "Separate a technical requirement from an approval step.",
    useWhen: "The buyer names an actual review or approval process.",
    drill:
      "List what is already validated and what is still undecided. Ask what the next review needs to establish.",
    check: "Did you distinguish what must be checked from who can authorize it?",
    guardrail: "Do not infer authority from titles or bypass the contact.",
    promptHint:
      "Ask what the next review must establish. Never assume technical fit amounts to approval.",
  },
  {
    id: "pro-relay",
    title: "Make a message easy to pass on",
    topic: "Enterprise qualification",
    audience: "rep",
    sourceIds: ["pro-process"],
    methodIds: ["relay"],
    cue: /\b(?:pass (?:it|this|that|along)|relay|managing members|leave a message|forward (?:it|this|that|a|the|your|an|to))\b/i,
    excludeCue: /\b(?:look\w*|moving|going) forward\b/i,
    objective: "Give a messenger something useful without making them the buyer.",
    useWhen: "The contact offers to relay a request or needs approval from others.",
    drill:
      "Prepare a one-sentence summary for the contact to share. Keep the next move with them if they offered to get back to you.",
    check: "Can the contact explain the purpose without accepting a meeting?",
    guardrail:
      "Do not ask for private contact details or ask a messenger to defend another person's role.",
    promptHint:
      "After consent to relay, add one concrete detail for the recipient. Do not repeat the summary or ask why someone has their role.",
  },
  {
    id: "pro-opening",
    title: "Make the first sentence count",
    topic: "Prospecting",
    audience: "rep",
    sourceIds: ["wiley-prospecting"],
    methodIds: ["purpose"],
    cue: /\b(?:who is this|why are you calling|calling about|what is this about)\b/i,
    objective: "Give a clear reason for the interruption.",
    useWhen: "The prospect asks who is calling or why.",
    drill:
      "State the known purpose in one breath. Give the other person space to correct relevance or end the exchange.",
    check: "Did the answer explain the reason without a second pitch?",
    guardrail:
      "Respect a refusal or channel preference. No invented referral or false familiarity.",
    promptHint:
      "Explain the verified purpose first. Leave room to decline without asking for a new channel.",
  },
  {
    id: "pro-self-review",
    title: "Ask the rep to diagnose the moment",
    topic: "Manager coaching",
    audience: "manager",
    sourceIds: ["pro-coach", "wiley-coaching"],
    methodIds: [],
    objective: "Turn one supported observation into one rehearsable action.",
    useWhen: "Multiple eligible conversations show the same missed opportunity.",
    drill:
      "Play the buyer turn. Pause before the rep's response. Ask what the rep heard, rehearse one alternative, then agree what to observe on the next relevant call.",
    check: "Can the rep identify the cue and demonstrate a different response?",
    guardrail:
      "Use verified examples only. Avoid disputed evidence and do not turn frequency of coaching into a performance target.",
  },

  ...rep(
    "Closing",
    ["acq-closing"],
    [
      {
        id: "acq-price-comparison",
        specificCue: true,
        title: "Understand what a price comparison includes",
        objective: "Learn where the buyer sees an actual difference between two offers.",
        useWhen: "The buyer says another option is cheaper and has not explained the difference.",
        drill:
          "Acknowledge the price comparison, then ask which service element or risk needs to be held constant to compare the two.",
        check: "Did the rep help the buyer compare equal scopes and hear their real objection?",
        guardrail:
          "Answer a direct price question when a verified figure is available. Never disparage the other provider or invent their terms.",
        methodIds: ["budget", "fit"],
        cue: /\b(?:other (?:quote|provider|option) (?:is|was) cheaper|competitor quoted|quoted me (?:less|lower)|your price is higher)\b/i,
        promptHint:
          "Acknowledge the cheaper comparison and ask which included service they need held constant. Do not guess competing terms or disparage another provider.",
      },
    ],
  ),
  ...manager(
    "Closing",
    ["acq-closing"],
    [
      {
        id: "acq-close-review",
        searchTerms: ["Closing Playbook"],
        title: "Audit the decision instead of counting pressure",
        objective: "Review how a rep responded to a real risk before a decision.",
        useWhen: "A manager notices many failed attempts to secure a next step.",
        drill:
          "Review the closing exchange and the earlier buyer concern. Rehearse an acknowledgment, a clarifying question and a clear close that leaves space to decline.",
        check: "Did the next step match what the buyer agreed to do?",
        guardrail:
          "A refusal ends solicitation. Do not ask repeatedly or infer that a handoff booked a deal.",
      },
    ],
  ),
  ...manager(
    "Acquisition and retention",
    ["acq-growth-case", "acq-creative", "acq-content"],
    [
      {
        id: "acq-brand-proof",
        searchTerms: ["Branding Playbook"],
        title: "Check that the brand promise can survive a sales call",
        objective: "Align the claims buyers encounter with the experience the team can deliver.",
        useWhen:
          "Prospects repeatedly arrive with a higher or different expectation than the offer supports.",
        drill:
          "Read one current acquisition message beside an approved quote and a reviewed call. Write an explanation consistent with all three.",
        check: "Does the description remain accurate for the audience that saw the message?",
        guardrail:
          "Use truthful claims and approved attribution. Do not invent popularity or customer outcomes.",
      },
      {
        id: "acq-creative-hook",
        searchTerms: ["Hooks Playbook"],
        title: "Write an opening that names the right problem",
        objective: "Earn attention from the intended audience without distorting the offer.",
        useWhen: "Early-stage messages get responses from people seeking a different result.",
        drill:
          "Write two openings for a real use case. Check that someone could reach the advertised result through the approved offer.",
        check: "Do the opening, next sentence and actual offer address the same job?",
        guardrail:
          "Exclude invented scarcity, exaggerated outcomes and unverified watch or activity signals.",
      },
      {
        id: "acq-creative-audit",
        searchTerms: ["Ads Playbook"],
        title: "Review each ad from first promise to first conversation",
        objective: "Detect when marketing creates confusion the sales team has to undo.",
        useWhen: "Ad creative changes lead volume or the quality of first calls.",
        drill:
          "Review the ad, landing page and three first-call openings. Record which expectation can be verified in each.",
        check:
          "Was the buyer's request consistent with the call agenda and the advertised package?",
        guardrail:
          "A high response rate alone does not establish a qualified or profitable campaign.",
      },
      {
        id: "acq-recurring-marketing",
        searchTerms: ["Marketing Machine"],
        title: "Keep a record of repeatable acquisition experiments",
        objective: "Give the team a way to reproduce successful creative and timing choices.",
        useWhen:
          "An acquisition channel works during individual pushes but loses consistency between them.",
        drill:
          "Track audience, message, source and verified stage counts for each creative test. Re-use what fits the next cohort.",
        check: "Can a second manager reproduce the test and name its tradeoffs?",
        guardrail:
          "Avoid claiming causal impact when attribution, audience or measurement windows changed.",
      },
      {
        id: "acq-nurture",
        searchTerms: ["Lead Nurture Playbook"],
        title: "Respond promptly through the buyer's chosen channel",
        objective: "Keep a requested conversation moving without sending unwanted follow-ups.",
        useWhen: "An inbound request has a documented purpose and contact preference.",
        drill:
          "Write the first response and one relevant reminder. Stop the exercise if the buyer declines or the preferred channel changes.",
        check: "Does each message address the request and respect the recorded consent?",
        guardrail: "Response speed never overrides contact preferences, quiet hours or an opt-out.",
      },
      {
        id: "acq-approve-proof",
        searchTerms: ["Proof Playbook"],
        title: "Verify the story behind each proof point",
        objective: "Make testimonials and examples specific enough to check.",
        useWhen:
          "A manager adds references, before-and-after results or case studies to an approved playbook.",
        drill:
          "For each claim, record source, period, scope, permission and known differences from the audience using it.",
        check: "Can the rep explain what the story demonstrates and when it does not apply?",
        guardrail:
          "Respect consent, confidentiality and attribution. Never convert an individual result into a promise.",
      },
      {
        id: "acq-price-change",
        searchTerms: ["Price Raise Playbook"],
        title: "Communicate a price change with the full terms",
        objective: "Give existing customers time to understand their choices.",
        useWhen: "A documented policy changes a current customer's rate, scope or renewal terms.",
        drill:
          "Draft an explanation that states who is affected, when it starts, what changes and their available options.",
        check: "Could the customer see their written options and the date needed for a decision?",
        guardrail: "Only communicate approved commercial terms and required notice periods.",
      },
    ],
  ),
  ...manager(
    "Acquisition and retention",
    ["acq-money", "acq-continuity"],
    [
      {
        id: "acq-promo-cash",
        searchTerms: ["Fast Cash Playbook"],
        title: "Check fulfillment before offering a promotion",
        objective: "Understand the cash and work created by a short-term campaign.",
        useWhen: "The team wants to collect earlier or use a seasonal promotion.",
        drill:
          "List expected receipts, delivery dates, capacity and refunds for an approved offer. Test whether service remains viable on a weaker outcome.",
        check: "Can operations honor the promotion without delaying existing customers?",
        guardrail:
          "Keep cash received, revenue recognized and contribution separate. No pressure based on internal cash needs.",
      },
      {
        id: "acq-customer-economics",
        searchTerms: ["Lifetime Value Playbook"],
        title: "Evaluate customer value across the relationship",
        objective:
          "Understand profit contribution and retention at the level of comparable customer groups.",
        useWhen: "Customers typically buy more than once or use ongoing service.",
        drill:
          "Compare time to first value, continued use, repeat purchases, cost to serve and refunds on a consistent cohort.",
        check: "Does the measurement explain the period, population and excluded records?",
        guardrail: "Do not infer future spend or consent to upsell from one call.",
      },
      {
        id: "acq-retention-signal",
        searchTerms: ["Retention Playbook"],
        title: "Find a reversible cause of disengagement",
        objective: "Offer help when the customer is still deciding how to use the service.",
        useWhen:
          "An active customer describes a specific problem with adoption or continued value.",
        drill:
          "Ask what still needs to work, agree one service action if wanted, and record whether it happened on the next review.",
        check: "Did the customer receive the requested help or a clean exit?",
        guardrail:
          "Honor cancellation and decline requests. Retention cannot depend on hidden friction.",
      },
    ],
  ),
  ...rep(
    "Enterprise qualification",
    ["pro-process"],
    [
      {
        id: "pro-accountant-relay",
        title: "Use the handoff the buyer offers",
        objective: "Give the referred person enough context to decide whether they should engage.",
        useWhen:
          "The buyer says their accountant handles the topic or offers to pass something to the decision owner.",
        drill:
          "Use the introduction or contact route already offered. Prepare the question for the person who handles it. Leave the intermediary out of any further work.",
        check: "Did the rep respect the current contact's role and proposed route?",
        guardrail:
          "Do not bypass the contact, ask them to justify an internal role, or treat referral as consent.",
        methodIds: ["relay", "stakeholders"],
        cue: /\b(?:our accountant|my accountant|our bookkeeper|my bookkeeper|handles (?:this|that|payroll)|decision maker)\b/i,
        promptHint:
          "Honor the route the buyer named. Do not add an item to forward or assume permission to make new contact.",
      },
    ],
  ),
  ...rep(
    "Discovery",
    ["huthwaite-spin", "black-swan"],
    [
      {
        id: "pro-support-priority",
        title: "Understand the service the buyer needs to keep",
        objective:
          "Treat a stated support requirement as fixed while clarifying what makes it important.",
        useWhen:
          "The buyer identifies a named contact, response reliability or access to human help as material.",
        drill:
          "Name the support standard the buyer values. Compare their example with what you can verify about your own service. Leave any unverified response time open.",
        check: "Did you use their example without asking them to repeat it?",
        guardrail:
          "Avoid implying a support level, callback time or service commitment that has not been confirmed.",
        methodIds: ["reflect", "budget", "fit", "information"],
        cue: /\b(?:someone to call|human (?:help|support)|dedicated (?:rep|contact)|(?:minutes?|hours?)[^.!?]{0,25}\b(?:solved|resolved)[^.!?]{0,55}\b(?:matters|important)|response time|support (?:matters|is important)|(?:same |a real )person (?:every time|to talk to))\b/i,
        promptHint:
          "Preserve the support requirement the buyer stated. Ask when that support matters most only if their example is still missing.",
      },
    ],
  ),
  ...rep(
    "Handoff",
    ["sandler-system", "meddpicc"],
    [
      {
        id: "pro-calendar-handoff",
        title: "Confirm the remaining calendar detail",
        objective: "Make a buyer-welcomed next step workable, with the right owner and channel.",
        useWhen:
          "The buyer asks for an invite, offers a particular time for a meeting or corrects a scheduling detail.",
        drill:
          "Repeat only the relevant accepted detail, then clarify the single missing item such as time zone or who sends the invitation.",
        check:
          "Can both parties identify the next action without treating tentative timing as acceptance?",
        guardrail:
          "Avoid sending an invite, choosing a contact channel or restarting a pitch without permission.",
        methodIds: ["handoff"],
        cue: /\b(?:send (?:me|us) (?:a|an|the) (?:calendar )?invit(?:e|ation)|put (?:it|that) on (?:my|our) calendar|(?:monday|tuesday|wednesday|thursday|friday) (?:works for me|will work|at [0-9]{1,2}(?::[0-5][0-9])?)|call me (?:on|after|at|next))\b/i,
        promptHint:
          "Keep the accepted date, timing or channel that was stated. Ask only about the missing calendar detail, and separate availability from agreement.",
      },
    ],
  ),
  ...manager(
    "Discovery",
    ["keenan-gap", "fc-helping-clients"],
    [
      {
        id: "pro-discovery-baseline",
        title: "Check the gap before presenting the fix",
        objective:
          "Define what happens today, the buyer's target state, and what currently stands in the way.",
        useWhen: "The problem is mentioned but the source or target is still vague.",
        drill:
          "Ask the rep to separate three columns in an authorized transcript: buyer facts about today, buyer goals, and unknowns. Rehearse the one question that would improve the decision.",
        check:
          "Are the proposed benefits grounded in a buyer goal and a problem the rep confirmed?",
        guardrail: "A reported inconvenience is not evidence of a financial loss or urgency.",
      },
      {
        id: "pro-mutual-fit-check",
        title: "Agree what makes the evaluation worth doing",
        objective: "Identify a result that is valuable to the buyer and feasible for the seller.",
        useWhen: "Both parties are discussing a demonstration or pilot.",
        drill:
          "Compare the intended outcome with the team's actual capabilities. State what the evaluation can answer and what will remain open.",
        check: "Did both parties state their expectations and a way to decide?",
        guardrail: "When there is a poor fit, agree to pause, revise scope or end the evaluation.",
      },
    ],
  ),
  ...manager(
    "Prospecting",
    ["weinberg-new-sales"],
    [
      {
        id: "pro-target-account",
        title: "Explain why this account is relevant",
        objective: "Help reps target accounts with a credible reason to talk.",
        useWhen: "Outbound coverage is broad and many prospects ask why they were contacted.",
        drill:
          "Name one verified trigger, one relevant problem it might create and a plain reason to speak. Read the line to a colleague playing the wrong account.",
        check: "Would the buyer recognize the trigger and understand why it matters?",
        guardrail:
          "Do not claim knowledge of a hidden problem or imply permission that the source lacks.",
      },
    ],
  ),
  ...manager(
    "Sales team coaching",
    ["rosen-champions", "wiley-acceleration"],
    [
      {
        id: "pro-elicited-action",
        title: "Let the rep choose the first change they can make",
        objective: "Turn a post-call review into an action the rep understands and can repeat.",
        useWhen:
          "A rep can describe the problem but relies on the manager to write every next line.",
        drill:
          "Pause at the key moment. Ask what the rep heard, what else they could try, and which response they would actually use.",
        check: "Did the rep name one action and when they plan to use it?",
        guardrail:
          "Use the rep's own role and goals. Leave systemic team problems out of individual performance judgments.",
      },
      {
        id: "pro-coaching-loop",
        title: "Measure a repeatable coaching intervention",
        objective:
          "Connect a defined exercise to a later observable behavior without overstating causality.",
        useWhen: "The team wants to know whether a revised practice session helps.",
        drill:
          "Freeze one skill definition and predefine the call cohort. Compare the same behavior before and after, retaining exclusions and data availability.",
        check: "Are both periods comparable and is the outcome metric separately sourced?",
        guardrail: "Describe results as observational unless the design supports causal inference.",
      },
    ],
  ),
  ...manager(
    "Enterprise qualification",
    ["prh-challenger-customer", "korn-ferry-complex"],
    [
      {
        id: "pro-buyer-consensus",
        title: "Help the buyer make an internal comparison",
        objective: "Learn where stakeholders agree and what each group still needs to know.",
        useWhen: "A contact says several budget holders or teams need to reach a decision.",
        drill:
          "Make a simple table of confirmed stakeholder concerns, criteria and evidence. Offer a shared brief only if the contact wants one.",
        check: "Could another stakeholder understand the decision without receiving another pitch?",
        guardrail:
          "Do not assume the contact will champion the proposal or replace their approval process.",
      },
      {
        id: "pro-economic-decision",
        title: "Separate business approval from procurement",
        objective: "Make it clear which decision exists and which steps remain.",
        useWhen:
          "The team hears positive feedback while approval or contract steps are still unresolved.",
        drill:
          "Write what is approved, who approved it and what procurement or implementation still needs. Leave unknowns visible.",
        check:
          "Can the manager distinguish favorable feedback from a commitment and a signed outcome?",
        guardrail: "Avoid forecast upgrades based on politeness, contact title or assumed budget.",
      },
    ],
  ),
  ...rep(
    "Enterprise qualification",
    ["miller-heiman-strategic", "rackham-major-account", "meddpicc"],
    [
      {
        id: "pro-contract-review-step",
        specificCue: true,
        title: "Clarify what contract review still requires",
        objective: "Record the buyer's actual review step separately from approval or signature.",
        useWhen: "The buyer names a contract, agreement or order form that a team must review.",
        drill:
          "Acknowledge the stated review step. Ask about the missing owner, document version or review requirement, whichever would help the buyer proceed.",
        check: "Did the rep use the stated review stage and ask about only one unresolved detail?",
        guardrail:
          "Do not infer an approval, signature or deadline from agreeing to review a document.",
        methodIds: ["stakeholders"],
        cue: /\b(?:legal|procurement|(?:our|my) (?:manager|director|team))\b[^.!?]{0,70}\breview\w*\b[^.!?]{0,55}\b(?:contract|agreement|order form)\b/i,
        promptHint:
          "Keep document review separate from approval or signature. Acknowledge the stated reviewer and ask about one missing requirement, owner or document version.",
      },
    ],
  ),
  ...manager(
    "Enterprise qualification",
    ["miller-heiman-strategic", "rackham-major-account"],
    [
      {
        id: "pro-agreement-dependencies",
        title: "Trace commitments to the person who made them",
        objective:
          "Separate requested, promised, completed and independently confirmed milestones.",
        useWhen: "Multiple people discuss an agreement, a payment or a launch date.",
        drill:
          "Review five call excerpts. Record the actor, action, item and condition for each. Show which statements would justify changing the deal's stage.",
        check: "Could a colleague identify which buyer-owned steps actually advanced the deal?",
        guardrail: "Use the approved system of record to confirm completion and commercial terms.",
      },
    ],
  ),
  ...manager(
    "Sales team coaching",
    ["jordan-vazzana-management", "bartlett-sales-coach"],
    [
      {
        id: "pro-behavior-to-result",
        title: "Coach one behavior and measure the outcome separately",
        objective: "Focus practice on a change the rep can make and measure consistently.",
        useWhen: "A manager wants to diagnose conversion from a handful of calls.",
        drill:
          "Choose one observable action, such as clarifying what a contract review needs. Define eligible exchanges, review baseline practice, and track a separate verified outcome.",
        check: "Do the behavior and the outcome each have a clear denominator and a data source?",
        guardrail:
          "Do not attribute a change in revenue to the drill without a suitable comparison.",
      },
      {
        id: "pro-rep-readiness",
        title: "Find the bottleneck in the rep's own role",
        objective: "Tailor practice to the rep's observed challenge and responsibilities.",
        useWhen: "Two reps miss the same outcome for different reasons.",
        drill:
          "Ask each rep to explain one decision in a recorded exchange. Choose a different practice goal only when their evidence differs.",
        check: "Did both reps agree on a specific behavior and a way to check it later?",
        guardrail: "Avoid drawing a skill conclusion from a single sparse example.",
      },
    ],
  ),
  ...manager(
    "Sales team coaching",
    ["acq-team-kit"],
    [
      {
        id: "acq-incentive-quality",
        title: "Check which behavior a sales incentive rewards",
        objective: "Reward verified progress and protect the buyer experience.",
        useWhen: "A new incentive could increase the number of meetings, quotes or accepted deals.",
        drill:
          "Review anonymized records before the change. Define verified acceptance, no-shows and cancellations before choosing a reward metric.",
        check: "Would the incentive reward meetings or transactions that were later disputed?",
        guardrail: "Keep the manager responsible for monitoring quality and misclassification.",
      },
    ],
  ),
  ...manager(
    "Acquisition and retention",
    ["acq-roadmap-stages", "acq-money-design"],
    [
      {
        id: "acq-nurture-to-renewal",
        title: "Align follow-up with the customer's stage",
        objective: "Use different evidence for a new lead, an active customer and a renewal.",
        useWhen: "The team applies the same follow-up sequence to leads and existing customers.",
        drill:
          "Create one example of each lifecycle stage. Note the customer's request, the allowed channel and one verified next action. Include a stop request.",
        check: "Does each action respect both the lifecycle stage and the contact's preference?",
        guardrail:
          "A payment, contract or prior conversation alone does not grant permission to pitch.",
      },
      {
        id: "acq-price-change-readiness",
        title: "Test a price change against delivery and support",
        objective: "Make a proposed price change measurable across the customer's experience.",
        useWhen: "A team considers new prices or payment structure.",
        drill:
          "Describe how the change affects onboarding, renewals and service capacity. Compare early reactions and verified later outcomes for comparable groups.",
        check: "Can the team distinguish an initial objection from a downgrade or cancellation?",
        guardrail: "Use actual written terms and authorizations for any individual customer.",
      },
    ],
  ),
  ...manager(
    "Lead generation",
    ["acq-core-four"],
    [
      {
        id: "acq-warm-consent",
        title: "Ask for a warm introduction with permission",
        searchTerms: ["Warm Outreach", "First 5 Clients Framework", "Core Four"],
        objective: "Make a referral easy to understand and decline.",
        useWhen: "A contact may know buyers who fit a defined use case.",
        drill:
          "Write a specific introduction request, describe what the referred person might gain, and give the contact an easy way to decline or ask first.",
        check: "Did both the referrer and the person referred have a clear choice?",
        guardrail: "A relationship with the referrer does not authorize outreach to the prospect.",
      },
      {
        id: "acq-lead-owner",
        title: "Give each acquisition channel an accountable owner",
        searchTerms: ["Employees", "The Lead Generation Roadmap", "Lead Getters"],
        objective: "Find which part of a lead source can be repeated reliably.",
        useWhen: "A manager delegates a previously owner-operated lead channel.",
        drill:
          "Have the new owner document the source, eligibility, handoff and one review metric. Reconcile two sample leads with the sales team.",
        check: "Can both teams explain which leads were qualified and which were duplicates?",
        guardrail: "Count each lead and accepted handoff once.",
      },
    ],
  ),
  ...manager(
    "Lead generation",
    ["acq-lead-agencies"],
    [
      {
        id: "acq-agency-transfer",
        title: "Review an agency handoff alongside first sales calls",
        objective: "Get a repeatable acquisition process and a verifiable account of lead quality.",
        useWhen: "An agency brings leads the sales team has difficulty qualifying.",
        drill:
          "Review the campaign's promise, its qualification criteria and three authorized call openings with the agency. Agree who maintains each part after handoff.",
        check:
          "Can the team explain whether any gap comes from targeting, promises or qualification?",
        guardrail:
          "Share authorized material only. Keep customer identities out of training examples.",
      },
    ],
  ),
  ...manager(
    "Lead generation",
    ["acq-lead-affiliates"],
    [
      {
        id: "acq-affiliate-introduction",
        title: "Check what an affiliate told the buyer",
        objective: "Preserve context and permission from the referral to the first conversation.",
        useWhen: "A partner offers to introduce prospects to the sales team.",
        drill:
          "Write an approved introduction, then rehearse with a buyer who expects a different offer. Route the mismatch back to the partner for correction.",
        check: "Does the buyer know why the team is calling and what they asked to receive?",
        guardrail: "Disclose the partner relationship when required and honor any channel limits.",
      },
    ],
  ),
  ...manager(
    "Lead generation",
    ["acq-open-to-goal"],
    [
      {
        id: "acq-lead-learning-block",
        title: "Track one acquisition experiment through qualified interest",
        searchTerms: ["More Better New", "Open to Goal"],
        objective: "Identify whether more acquisition work produces usable opportunities.",
        useWhen: "Outreach activity rises without a clear change in pipeline.",
        drill:
          "Freeze one audience and one definition of qualified interest. Compare the same exposure window before and after a single creative or channel change.",
        check: "Can the team distinguish activity, eligible interest and accepted next steps?",
        guardrail: "Never increase volume by ignoring consent or delivery capacity.",
      },
    ],
  ),
];
