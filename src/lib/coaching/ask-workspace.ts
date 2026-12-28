import { invokeEdge } from "@/lib/invokeEdge";
import { supabase } from "@/integrations/supabase/client";
import type { AskSource } from "../../../supabase/functions/_shared/coaching/ask-evidence";
import { askScopeKey } from "../../../supabase/functions/_shared/coaching/ask-context";
import type { ActionConfirmation, IntelligenceSnapshot } from "@/lib/bylda-v2/types";
export type { AskSource };

export type QuestionScope = {
  kind: "workspace" | "calls" | "reports" | "call" | "report" | "personal";
  id?: string;
  threadId?: string;
  parentId?: string;
};

export const askHistoryQuery = (
  org: string,
  user: string,
  scope: QuestionScope,
  repId?: string,
) => ({
  queryKey: [
    "coaching-ask-history",
    org,
    user,
    scope.kind,
    scope.id ?? "",
    repId ?? "",
    scope.threadId ?? "",
  ],
  enabled: !!org && !!user,
  queryFn: async (): Promise<
    Array<{
      id: string;
      question: string;
      answer: string;
      citations: AskSource[];
      created_at: string;
      action?: ActionConfirmation;
      snapshot?: IntelligenceSnapshot;
    }>
  > => {
    // Preserve scoped legacy history while the additive action columns are rolling out.
    const history = (fields: string) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any)
        .from("coaching_ask_history")
        .select(fields)
        .eq("organization_id", org)
        .eq("user_id", user)
        .eq("scope_key", askScopeKey(scope, repId, scope.threadId))
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(20);
    let response = await history(
      "id,question,answer,citations,created_at,action_id,action_key,snapshot",
    );
    if (["42703", "PGRST204"].includes(response.error?.code))
      response = await history("id,question,answer,citations,created_at");
    const { data, error } = response;
    if (error) throw error;
    return await Promise.all(
      (data ?? []).map(
        async (row: {
          id: string;
          question: string;
          answer: string;
          citations: AskSource[];
          created_at: string;
          action_id?: string;
          action_key?: string;
          snapshot?: IntelligenceSnapshot;
        }) => {
          if (!row.action_id || !row.action_key) return row;
          // Historical text does not grant current action scope. Re-authorize the proposal.
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const checked = await (supabase as any).rpc("check_coaching_action", {
            p_org: org,
            p_id: row.action_id,
            p_key: row.action_key,
          });
          if (checked.error) {
            if (checked.error.code === "42501") return row;
            throw checked.error;
          }
          return { ...row, action: checked.data as ActionConfirmation };
        },
      ),
    );
  },
});

export async function readWorkspaceAnswer(response: Response, onText?: (answer: string) => void) {
  if (!response.headers.get("content-type")?.includes("text/event-stream") || !response.body)
    throw new Error("Bylda did not return a conversation stream.");

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let answer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      let match: RegExpExecArray | null;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        const frame = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        const data = frame
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (!data || data === "[DONE]") continue;
        const event = JSON.parse(data);
        if (event.error) throw new Error("The answer was interrupted. Try again.");
        if (typeof event.text === "string") {
          answer += event.text;
          onText?.(answer);
        }
      }
    }
    if (buffer.trim() || !answer.trim()) throw new Error("The answer was interrupted. Try again.");
    return answer;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function branchWorkspaceAnswer(
  orgId: string,
  scope: QuestionScope,
  repId: string | undefined,
  threadId: string | undefined,
  answerId: string,
  signal: AbortSignal,
) {
  const result = await invokeEdge<{ thread_id: string }>(
    "coaching-ask",
    {
      organization_id: orgId,
      scope,
      rep_id: repId,
      thread_id: threadId,
      branch_from: answerId,
    },
    { timeoutMs: 15000, retries: 0, signal },
  );
  return result.thread_id;
}

export async function askWorkspace(
  orgId: string,
  question: string,
  scope: QuestionScope,
  repId?: string,
  signal?: AbortSignal,
  onText?: (answer: string) => void,
) {
  const { threadId, parentId, ...selection } = scope;
  const result = await invokeEdge<{
    history_id?: string;
    answer: string;
    citations: AskSource[];
    sources_searched: number;
    action?: ActionConfirmation;
    snapshot?: IntelligenceSnapshot;
  }>(
    "coaching-ask",
    {
      organization_id: orgId,
      question,
      scope: selection,
      rep_id: repId,
      thread_id: threadId,
      parent_id: parentId,
    },
    { timeoutMs: 90000, retries: 0, signal },
  );
  onText?.(result.answer);
  return result;
}
