/** Frontend contracts. These do not declare or replace backend endpoints. */
export type Role = "manager" | "representative";
export type EvidenceLevel =
  | "observed"
  | "inferred"
  | "pattern"
  | "association"
  | "recommendation"
  | "measured-change";
export type Period = { start: string; end: string; label: string };
export type Measurement = {
  observed: number;
  eligible: number;
  period: Period;
  limitation?: string;
};
export type BehaviorKey = "discovery" | "clarification" | "listening" | "premature" | "next-step";
export type Fingerprint = Record<BehaviorKey, Measurement | null>;
export type EvidenceReference = {
  id: string;
  conversationId: string;
  start: number;
  end: number;
  speaker: "representative" | "buyer";
  summary: string;
  kind: "summary" | "verbatim";
  available: boolean;
};
export type BehavioralEvent = EvidenceReference & {
  behavior: BehaviorKey;
  eligible: boolean;
  observed: boolean;
};
export type BehavioralFinding = {
  id: string;
  title: string;
  interpretation: string;
  level: EvidenceLevel;
  measurement: Measurement;
  evidenceIds: string[];
  limitation: string;
  recommendation: string;
};
export type Conversation = {
  id: string;
  title: string;
  representativeId: string;
  representative: string;
  occurredAt: string;
  duration: number | null;
  outcome: string | null;
  finding: string;
  status: "analyzed" | "processing" | "failed" | "unknown";
  transcriptStatus: "complete" | "partial" | "unavailable";
  evidence: EvidenceReference[];
  fingerprint: Fingerprint;
  recordingUrl: string | null;
  shared: boolean;
};
export type BehavioralPattern = {
  id: string;
  title: string;
  observations: number;
  conversationIds: string[];
  findingId: string;
};
export type RepresentativeProfile = {
  id: string;
  name: string;
  fingerprint: Fingerprint;
  calls: number;
  shared: boolean;
};
export type BuyerConcern = {
  id: string;
  title: string;
  description: string;
  occurrences: number;
  stages: number[];
  hypothesis: string;
  evidenceIds: string[];
};
export type OutcomeRelationship = {
  behavior: BehaviorKey;
  response: string;
  measurement: Measurement;
  level: "association";
  limitation: string;
};
export type KnowledgeObject = {
  id: string;
  title: string;
  maturity: "observation" | "pattern" | "candidate" | "reviewed";
  version: number;
  guidance: string;
  evidenceIds: string[];
  visibility: "personal" | "organization";
  history?: { version: number; title: string; guidance: string }[];
  draft?: {
    version: number;
    title: string;
    guidance: string;
    whenToUse: string;
    avoid: string;
    changeNote: string;
    status: "draft" | "submitted" | "changes-requested" | "rejected";
  };
};
export type ObjectiveStatus =
  | "draft"
  | "assigned"
  | "accepted"
  | "observing"
  | "review"
  | "completed"
  | "follow-up"
  | "monitoring"
  | "disputed";
export type DevelopmentObjective = {
  definitionId?: string;
  illustrativeReview?: boolean;
  priorWindow?: Measurement;
  id: string;
  version: number;
  title: string;
  behavior: BehaviorKey;
  participantIds: string[];
  baseline: Measurement;
  followUp: Measurement | null;
  targetEligible: number;
  status: ObjectiveStatus;
  evidenceIds: string[];
  observationEnd: string;
  history: { status: ObjectiveStatus; at: string }[];
};
export type ReportSnapshot = {
  id: string;
  version: number;
  title: string;
  scope: "personal" | "team" | "manager";
  ownerId: string | null;
  period: Period;
  createdAt: string;
  calls: number | null;
  audience?: string;
  cadence?: "daily" | "weekly" | "monthly" | "custom";
  series?: string;
  coverageLine?: string;
  executiveNote?: string;
  emailSummary?: string;
  emailFocus?: string;
  printChapterGroups?: string[][];
  headline: string;
  introduction: string;
  fingerprint: Fingerprint;
  evidenceIds: string[];
  chapters: { id: string; title: string; body: string }[];
  limitations: string[];
  available: boolean;
};
export type IntelligenceSnapshot = {
  salesSources?: { call: string; label: string }[];
  id: string;
  title: string;
  kind: "fingerprint" | "comparison" | "timeline" | "report";
  evidenceIds: string[];
};
export type ActionStatus = "review" | "executing" | "success" | "uncertain" | "failed";
export type ActionConfirmation = {
  id: string;
  kind: "assign-objective" | "monitor";
  status: ActionStatus;
  idempotencyKey: string;
  summary: string;
  version: number;
};
export type AskMessage = {
  historyId?: string;
  salesSources?: { call: string; label: string }[];
  id: string;
  role: "user" | "assistant";
  content: string;
  scope: string;
  evidenceIds: string[];
  snapshot?: IntelligenceSnapshot;
  action?: ActionConfirmation;
  sources?: {
    id: string;
    conversationId: string;
    runId: string;
    runKind?: "behavior" | "canonical";
    turnId: number;
    seconds: number | null;
    speaker: string;
    text: string;
  }[];
};
export type WorkspaceData = {
  reviewQueueExclusions?: string[];
  administration?: import("./admin-fixtures").AdminSpecimen;
  investigations?: InvestigationData;
  callPage?: { total: number | null; nextOffset: number | null };
  teamFingerprint: Fingerprint | null;
  conversations: Conversation[];
  people: RepresentativeProfile[];
  findings: BehavioralFinding[];
  patterns: BehavioralPattern[];
  concerns: BuyerConcern[];
  knowledge: KnowledgeObject[];
  objectives: DevelopmentObjective[];
  reports: ReportSnapshot[];
};
export type WriteReceipt<T> =
  | { mode: "demo"; persisted: false; value: T }
  | { mode: "live"; persisted: true; value: T };
export type InvestigationData = {
  suggestedPatterns: {
    id: string;
    title: string;
    calls: number;
    reps: number;
    maturity: string;
    note: string;
  }[];
  segments: { name: string; observed: number; eligible: number }[];
  weeks: readonly (readonly [number, number])[];
  evidence: {
    id: string;
    time: string;
    name: string;
    reading: string;
    quote: string;
    group: string;
  }[];
  buyerContexts: {
    id: string;
    label: string;
    description: string;
    eligible: number;
    direct: number;
    clarifies: number;
  }[];
  buyingSignals: {
    id: string;
    title: string;
    calls: number;
    nextStep: number | null;
    noNextStep: number | null;
    unknown: number | null;
    response: string;
  }[];
  objectionResponses: {
    title: string;
    used: number;
    resolved: number;
    known: number;
    example: string;
  }[];
};
export type AskThread = {
  id?: string;
  scope: string;
  title: string;
  updatedAt: string;
};
export interface FrontendService {
  readonly mode: "demo" | "live";
  readonly context?: {
    organizationId: string;
    userId: string;
    representativeId: string | null;
    manager: boolean;
  };
  load(signal?: AbortSignal): Promise<WorkspaceData>;
  ask(
    messages: AskMessage[],
    scope: string,
    signal?: AbortSignal,
    threadId?: string,
  ): Promise<AskMessage>;
  saveObjective(
    objective: DevelopmentObjective,
    expectedVersion: number,
  ): Promise<WriteReceipt<DevelopmentObjective>>;
  execute(action: ActionConfirmation): Promise<WriteReceipt<ActionConfirmation>>;
  listThreads?(signal: AbortSignal): Promise<AskThread[]>;
  branchChat?(
    scope: string,
    threadId: string | undefined,
    answerId: string,
    signal: AbortSignal,
  ): Promise<string>;
  restoreConversation?(
    scope: string,
    signal?: AbortSignal,
    threadId?: string,
  ): Promise<AskMessage[]>;
  checkAction?(action: ActionConfirmation): Promise<ActionConfirmation>;
  loadMoreCalls?(
    offset: number,
    signal?: AbortSignal,
  ): Promise<{ conversations: Conversation[]; total: number | null; nextOffset: number | null }>;
}
export const behaviorLabels: Record<BehaviorKey, string> = {
  discovery: "Asks about needs",
  clarification: "Clarifies before answering",
  listening: "Checks understanding",
  premature: "Answers before clarifying (lower is better)",
  "next-step": "Confirms next step",
};
export const behaviorKeys = Object.keys(behaviorLabels) as BehaviorKey[];
export const behaviorPractice: Record<BehaviorKey, string> = {
  discovery: "Ask about the buyer’s needs and constraints before recommending a solution.",
  clarification: "Ask one clarifying question before answering an unresolved concern.",
  listening: "Reflect the buyer’s specific point, then check your understanding.",
  premature: "Clarify the underlying concern before pitching or advancing the conversation.",
  "next-step": "Agree an action, owner, and time with the buyer before closing.",
};
export const emptyWorkspace = (): WorkspaceData => ({
  teamFingerprint: null,
  conversations: [],
  people: [],
  findings: [],
  patterns: [],
  concerns: [],
  knowledge: [],
  objectives: [],
  reports: [],
});
