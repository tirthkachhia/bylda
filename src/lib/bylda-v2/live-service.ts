import { askSubject, matchAskRep } from "../../../supabase/functions/_shared/coaching/ask-openings";
import { loadCoachingCallsPage, type CoachingCall } from "@/lib/coaching/calls";
import { askWorkspace, askHistoryQuery, branchWorkspaceAnswer } from "@/lib/coaching/ask-workspace";
import { questionScope, storedAskScope } from "./ask-scope";
import { salesQuestion, salesAnswer, salesSchema, saleLabels } from "./sales";
import { ActionOutcomeError } from "./action-error";
import { emptyWorkspace, type FrontendService, type Conversation } from "./types";
import type { ActionConfirmation } from "./types";
import { supabase } from "@/integrations/supabase/client";
import { isAskUuid } from "../../../supabase/functions/_shared/coaching/ask-context";
import { saveLiveObjective } from "./development-service";
/** Calls only verified existing clients. Unmapped intelligence stays unavailable, never demo-filled. */
export function createLiveService(
  organizationId: string,
  representativeId: string | null,
  manager: boolean,
  userId?: string,
): FrontendService {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const writeKeys = new Map<string, string>();
  const validAction = (action: ActionConfirmation) => {
    if (
      !organizationId ||
      (!manager && !representativeId) ||
      !isAskUuid(action.id) ||
      !isAskUuid(action.idempotencyKey)
    )
      throw new ActionOutcomeError(
        "failed",
        "A reviewed server action is required. No changes were saved.",
      );
  };
  const checkAction = async (action: ActionConfirmation): Promise<ActionConfirmation> => {
    validAction(action);
    const { data, error } = await db.rpc("check_coaching_action", {
      p_org: organizationId,
      p_id: action.id,
      p_key: action.idempotencyKey,
    });
    if (error) throw error;
    if (
      !data ||
      data.id !== action.id ||
      data.idempotencyKey !== action.idempotencyKey ||
      !["review", "success"].includes(data.status)
    )
      throw new Error("Action status is unavailable.");
    return data;
  };
  const askContext = async (scope: string) => {
    const { repId: selectedRep, ...parsed } = questionScope(scope, manager);
    if (selectedRep !== undefined && !isAskUuid(selectedRep))
      throw new Error("Choose a valid representative in Calls.");
    let repId =
      manager && parsed.kind !== "personal" ? selectedRep : (representativeId ?? undefined);
    // Manager access loads no personal profile. Resolve only the actor's own link,
    // independently of the representative selected in Calls.
    if (manager && parsed.kind === "personal" && !repId && userId) {
      const { data, error } = await db
        .from("reps")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw new Error("Personal scope could not be checked.");
      repId = data?.id;
    }
    if (parsed.kind === "personal" && !repId)
      throw new Error("A linked personal representative is required.");
    return { scope: parsed, repId };
  };
  return {
    mode: "live",
    context: userId ? { organizationId, userId, representativeId, manager } : undefined,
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
    async listThreads(signal) {
      if (!organizationId || !userId || (!manager && !representativeId)) return [];
      const { data, error } = await db
        .rpc("coaching_ask_threads", { p_org: organizationId })
        .abortSignal(signal);
      signal.throwIfAborted();
      if (error) throw new Error("Saved chats could not load. Try again.");
      return data.flatMap((row: { scope_key: string; title: string; updated_at: string }) => {
        const parsed = storedAskScope(row.scope_key, manager, representativeId);
        return parsed ? [{ ...parsed, title: row.title, updatedAt: row.updated_at }] : [];
      });
    },
    async branchChat(scope, threadId, answerId, signal) {
      if (!organizationId || !userId || (!manager && !representativeId))
        throw new Error("Workspace access required.");
      const context = await askContext(scope);
      signal.throwIfAborted();
      const id = await branchWorkspaceAnswer(
        organizationId,
        context.scope,
        context.repId,
        threadId,
        answerId,
        signal,
      );
      if (!isAskUuid(id)) throw new Error("The chat could not be opened. Check Saved chats.");
      return id;
    },
    async ask(messages, scope, signal, threadId) {
      if (!organizationId || (!manager && !representativeId))
        throw new Error("Authorized workspace membership is required.");
      signal?.throwIfAborted();
      const question = messages.at(-1)?.content ?? "";
      const context = await askContext(scope);
      signal?.throwIfAborted();
      if (!userId && !threadId && salesQuestion(question)) {
        const kind = context.scope.kind;
        const message = {
          id: crypto.randomUUID(),
          role: "assistant" as const,
          scope,
          evidenceIds: [],
        };
        if (
          kind === "reports" ||
          ((kind === "call" || kind === "report") && !isAskUuid(context.scope.id ?? ""))
        )
          return {
            ...message,
            content: "Open a specific report or call to check its sales outcomes.",
          };
        if (
          /\b(?:yesterday|today|month|quarter|year|week|last \d+ days|since|between|before|after)\b/i.test(
            question,
          )
        )
          return {
            ...message,
            content: "Choose the period in Intelligence to review sales outcomes for those dates.",
          };
        const name = askSubject(question).name;
        let salesRep = context.repId;
        if (name) {
          const roster: { id: string; name: string }[] = [];
          for (let page = 0; ; page += 500) {
            const { data, error } = await db
              .from("reps")
              .select("id,name")
              .eq("organization_id", organizationId)
              .eq("status", "active")
              .order("id")
              .range(page, page + 499);
            if (error || !data) throw new Error("Representative access could not be checked.");
            roster.push(...data);
            if (data.length < 500) break;
          }
          const matched = matchAskRep(name, roster, salesRep);
          if (!matched.rep) return { ...message, content: matched.message };
          salesRep = matched.rep.id;
        }
        const { data, error } = await db
          .rpc("coaching_sales_evidence", {
            p_org: organizationId,
            p_days: 60,
            p_rep: salesRep ?? null,
            p_call: kind === "call" ? context.scope.id : null,
            p_report: kind === "report" ? context.scope.id : null,
            p_focus: null,
          })
          .abortSignal(signal ?? new AbortController().signal);
        signal?.throwIfAborted();
        if (error) throw new Error("Sales records could not be checked. Refresh and retry.");
        const records = salesSchema.parse(data);
        return {
          ...message,
          content: salesAnswer(records, kind === "call" || kind === "report" ? kind : "period"),
          salesSources: records.rows
            .filter((r) => r.provider && !r.excluded)
            .slice(0, 5)
            .map((r) => ({ call: r.id, label: r.at.slice(0, 10) + " · " + saleLabels[r.sale] })),
        };
      }
      const parentId = messages.at(-2)?.historyId;
      const response = await askWorkspace(
        organizationId,
        question,
        { ...context.scope, ...(threadId ? { threadId } : {}), ...(parentId ? { parentId } : {}) },
        context.repId,
        signal,
      );
      signal?.throwIfAborted();
      return {
        id: crypto.randomUUID(),
        role: "assistant",
        content: response.answer,
        historyId: response.history_id,
        scope,
        evidenceIds: response.citations.map((c) => c.id),
        action: response.action,
        snapshot: response.snapshot,
        salesSources: response.snapshot?.salesSources,
        sources: response.citations.map((c) => ({
          id: c.id,
          conversationId: c.call_id,
          runId: c.run_id,
          runKind: c.run_kind,
          turnId: c.turn_id,
          seconds: c.start_s,
          speaker: c.speaker,
          text: c.text,
        })),
      };
    },
    async restoreConversation(scope, signal, threadId) {
      if (!organizationId || !userId || (!manager && !representativeId)) return [];
      signal?.throwIfAborted();
      const context = await askContext(scope);
      signal?.throwIfAborted();
      const rows = await askHistoryQuery(
        organizationId,
        userId,
        threadId ? { ...context.scope, threadId } : context.scope,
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
          historyId: row.id,
          role: "assistant" as const,
          content: row.answer,
          scope,
          evidenceIds: row.citations.map((c) => c.id),
          action: row.action,
          snapshot: row.snapshot,
          salesSources: row.snapshot?.salesSources,
          sources: row.citations.map((c) => ({
            id: c.id,
            conversationId: c.call_id,
            runId: c.run_id,
            runKind: c.run_kind,
            turnId: c.turn_id,
            seconds: c.start_s,
            speaker: c.speaker,
            text: c.text,
          })),
        },
      ]);
    },
    checkAction,
    async saveObjective(objective, expectedVersion) {
      if (!organizationId || (!manager && !representativeId) || !objective.definitionId)
        throw new ActionOutcomeError(
          "failed",
          "An approved source definition and authorized workspace are required. No changes were saved.",
        );
      const attempt = `${objective.id}:${expectedVersion}:${objective.status}`,
        key = writeKeys.get(attempt) ?? crypto.randomUUID();
      writeKeys.set(attempt, key);
      const value = await saveLiveObjective(
        organizationId,
        objective.id,
        expectedVersion,
        {
          definitionId: objective.definitionId,
          title: objective.title,
          participantIds: objective.participantIds,
          targetEligible: objective.targetEligible,
          observationEnd: objective.observationEnd,
          status: objective.status,
          reviewed: true,
        },
        key,
      );
      return { mode: "live", persisted: true, value };
    },
    async execute(action) {
      validAction(action);
      if (action.status !== "review")
        throw new ActionOutcomeError("failed", "Review this action before executing it.");
      try {
        const { data, error } = await db.rpc("execute_coaching_action", {
          p_org: organizationId,
          p_id: action.id,
          p_version: action.version,
          p_key: action.idempotencyKey,
        });
        if (error) {
          if (/^(22|23|40|42|55|P000[12]|PGRST)/.test(error.code ?? ""))
            throw new ActionOutcomeError("failed", error.message);
          throw error;
        }
        if (
          !data ||
          data.status !== "success" ||
          data.id !== action.id ||
          data.idempotencyKey !== action.idempotencyKey
        )
          throw new Error("The confirmed outcome was not returned.");
        return { mode: "live", persisted: true, value: data as ActionConfirmation };
      } catch (error) {
        if (error instanceof ActionOutcomeError) throw error;
        try {
          const current = await checkAction(action);
          if (current.status === "success")
            return { mode: "live", persisted: true, value: current };
        } catch {
          /* Preserve the original key when verification is also interrupted. */
        }
        throw new ActionOutcomeError(
          "uncertain",
          "The action outcome is uncertain. Check its status using the original key before retrying.",
        );
      }
    },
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
      c.coaching_stage === "screened"
        ? "Automated screening only. No buyer conversation to score."
        : status === "failed"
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
