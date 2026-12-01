import { loadCoachingCallsPage } from "@/lib/coaching/calls";
import { askWorkspace } from "@/lib/coaching/ask-workspace";
import { emptyWorkspace, type FrontendService } from "./types";
/** Calls only verified existing clients. Unmapped intelligence stays unavailable, never demo-filled. */
export function createLiveService(
  organizationId: string,
  representativeId: string | null,
  manager: boolean,
): FrontendService {
  const unavailable = async (): Promise<never> => {
    throw new Error("This capability is awaiting backend integration. No changes were saved.");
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
      data.conversations = page.calls.map((c) => ({
        id: c.id,
        title: c.company || c.contactName || "Conversation",
        representativeId: c.rep_id ?? "",
        representative: c.repName ?? "Unassigned",
        occurredAt: c.started_at ?? c.created_at,
        duration: c.duration,
        outcome: c.disposition,
        finding: c.insight?.summary ?? "Behavioral evidence has not been mapped to this view.",
        status:
          c.coaching_stage === "failed"
            ? "failed"
            : c.coaching_stage && c.coaching_stage !== "analyzed"
              ? "processing"
              : "analyzed",
        transcriptStatus: c.transcript ? "complete" : "unavailable",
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
      }));
      return data;
    },
    async ask(messages, scope, signal) {
      if (!organizationId || (!manager && !representativeId))
        throw new Error("Authorized workspace membership is required.");
      const question = messages.at(-1)?.content ?? "";
      const response = await askWorkspace(
        organizationId,
        question,
        { kind: manager ? "workspace" : "personal" },
        manager ? undefined : (representativeId ?? undefined),
        signal,
      );
      return {
        id: crypto.randomUUID(),
        role: "assistant",
        content: response.answer,
        scope,
        evidenceIds: [],
      };
    },
    saveObjective: unavailable,
    execute: unavailable,
  };
}
