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
  status: "analyzed" | "processing" | "failed";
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
  calls: number;
  headline: string;
  introduction: string;
  fingerprint: Fingerprint;
  evidenceIds: string[];
  chapters: { id: string; title: string; body: string }[];
  limitations: string[];
  available: boolean;
};
export type IntelligenceSnapshot = {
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
  id: string;
  role: "user" | "assistant";
  content: string;
  scope: string;
  evidenceIds: string[];
  snapshot?: IntelligenceSnapshot;
  action?: ActionConfirmation;
};
export type WorkspaceData = {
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
export interface FrontendService {
  readonly mode: "demo" | "live";
  load(signal?: AbortSignal): Promise<WorkspaceData>;
  ask(messages: AskMessage[], scope: string, signal?: AbortSignal): Promise<AskMessage>;
  saveObjective(
    objective: DevelopmentObjective,
    expectedVersion: number,
  ): Promise<WriteReceipt<DevelopmentObjective>>;
  execute(action: ActionConfirmation): Promise<WriteReceipt<ActionConfirmation>>;
}
export const behaviorLabels: Record<BehaviorKey, string> = {
  discovery: "Needs discovery",
  clarification: "Objection clarification",
  listening: "Active listening",
  premature: "Premature responses",
  "next-step": "Next-step confirmation",
};
export const behaviorKeys = Object.keys(behaviorLabels) as BehaviorKey[];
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
