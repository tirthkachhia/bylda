import { loadCoachingCallsPage, type CoachingCall } from "@/lib/coaching/calls";
import { askWorkspace, askHistoryQuery } from "@/lib/coaching/ask-workspace";
import { questionScope } from "./ask-scope";
import { ActionOutcomeError } from "./action-error";
import { emptyWorkspace, type FrontendService, type Conversation } from "./types";
/** Calls only verified existing clients. Unmapped intelligence stays unavailable, never demo-filled. */
export function createLiveService(
  organizationId: string,
  representativeId: string | null,
  manager: boolean,
  userId?: string,
): FrontendService {
  const unavailable = async (): Promise<never> => {
    throw new ActionOutcomeError(
      "failed",
      "This capability is awaiting backend integration. No changes were saved.",
    );
  };
  const askContext = (scope: string) => {
    const parsed = questionScope(scope, manager);
    const repId =
      manager && parsed.kind !== "personal" ? undefined : (representativeId ?? undefined);
    if (parsed.kind === "personal" && !repId)
      throw new Error("A linked personal representative is required.");
    return { scope: parsed, repId };
  };
  return {
    mode: "live",
    async load(signal) {
      if (!organizationId || (!manager && !representativeId))
        throw new Error("Authorized workspace membership is required.");
      signal?.throwIfAborted();
      const page = await loadCoachingCallsPage(
        { organizationId, repId: manager ? null : representativeId, since: null },
        0,
      );
      signal?.throwIfAborted();
      const data = emptyWorkspace();
      data.callPage = { total: page.total, nextOffset: page.nextOffset };
      data.conversations = page.calls.map(mapLiveCall);
      return data;
    },
    async loadMoreCalls(offset, signal) {
      if (!organizationId || (!manager && !representativeId))
        throw new Error("Authorized workspace membership is required.");
      if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid call page.");
      signal?.throwIfAborted();
      const page = await loadCoachingCallsPage(
        { organizationId, repId: manager ? null : representativeId, since: null },
        offset,
      );
      signal?.throwIfAborted();
      return {
        conversations: page.calls.map(mapLiveCall),
        total: page.total,
        nextOffset: page.nextOffset,
      };
    },
    async ask(messages, scope, signal) {
      if (!organizationId || (!manager && !representativeId))
        throw new Error("Authorized workspace membership is required.");
      signal?.throwIfAborted();
      const question = messages.at(-1)?.content ?? "";
      const context = askContext(scope);
      const response = await askWorkspace(
        organizationId,
        question,
        context.scope,
        context.repId,
        signal,
      );
      signal?.throwIfAborted();
      return {
        id: crypto.randomUUID(),
        role: "assistant",
        content: response.answer,
        scope,
        evidenceIds: response.citations.map((c) => c.id),
        sources: response.citations.map((c) => ({
          id: c.id,
          conversationId: c.call_id,
          runId: c.run_id,
          turnId: c.turn_id,
          seconds: c.start_s,
          speaker: c.speaker,
          text: c.text,
        })),
      };
    },
    async restoreConversation(scope, signal) {
      if (!organizationId || !userId || (!manager && !representativeId)) return [];
      signal?.throwIfAborted();
      const context = askContext(scope);
      const rows = await askHistoryQuery(
        organizationId,
        userId,
        context.scope,
        context.repId,
      ).queryFn();
      signal?.throwIfAborted();
      return [...rows].reverse().flatMap((row) => [
        {
          id: `${row.id}:question`,
          role: "user" as const,
          content: row.question,
          scope,
          evidenceIds: [],
        },
        {
          id: `${row.id}:answer`,
          role: "assistant" as const,
          content: row.answer,
          scope,
          evidenceIds: row.citations.map((c) => c.id),
          sources: row.citations.map((c) => ({
            id: c.id,
            conversationId: c.call_id,
            runId: c.run_id,
            turnId: c.turn_id,
            seconds: c.start_s,
            speaker: c.speaker,
            text: c.text,
          })),
        },
      ]);
    },
    checkAction: unavailable,
    saveObjective: unavailable,
    execute: unavailable,
  };
}

function mapLiveCall(c: CoachingCall): Conversation {
  const status: Conversation["status"] = ["failed", "analysis_failed"].includes(
    c.coaching_stage ?? "",
  )
    ? "failed"
    : ["queued", "transcribing", "transcribed", "scoring", "analyzing"].includes(
          c.coaching_stage ?? "",
        )
      ? "processing"
      : c.coaching_stage === "analyzed" || (!c.coaching_stage && c.insight)
        ? "analyzed"
        : "unknown";
  return {
    id: c.id,
    title: c.company || c.contactName || "Conversation",
    representativeId: c.rep_id ?? "",
    representative: c.repName ?? "Unassigned",
    occurredAt: c.started_at ?? c.created_at,
    duration: c.duration,
    outcome: c.disposition,
    finding:
      status === "failed"
        ? "Processing failed. Open the existing call review to inspect available sources and retry."
        : status === "processing"
          ? "Processing is in progress. A current analysis is not available yet."
          : status === "analyzed"
            ? (c.insight?.summary ?? "Behavioral evidence has not been mapped to this view.")
            : "The current processing state is unavailable.",
    status,
    transcriptStatus: c.transcript?.trim() ? "complete" : "unavailable",
    evidence: [],
    fingerprint: {
      discovery: null,
      clarification: null,
      listening: null,
      premature: null,
      "next-step": null,
    },
    recordingUrl: null,
    shared: false,
  };
}
