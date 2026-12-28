export type AskScope = {
  kind: "workspace" | "calls" | "reports" | "call" | "report" | "personal";
  id?: string;
};

export const isAskUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export class AskContextError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export function askScopeKey(scope: AskScope, repId?: string | null, threadId?: string) {
  const key = `${scope.kind}:${scope.id?.toLowerCase() ?? ""}:${repId?.toLowerCase() ?? ""}`;
  if (threadId === undefined) return key;
  if (!isAskUuid(threadId)) throw new AskContextError("Invalid conversation", 400);
  return key + ":thread:" + threadId.toLowerCase();
}

/** Validate before building PostgREST filters or history keys. */
export function parseAskScope(value: unknown, repId: unknown): AskScope {
  const scope = value as Record<string, unknown> | null;
  if (
    !scope ||
    typeof scope.kind !== "string" ||
    !["workspace", "calls", "reports", "call", "report", "personal"].includes(String(scope.kind)) ||
    (["call", "report"].includes(String(scope.kind))
      ? !isAskUuid(scope.id)
      : scope.id !== undefined) ||
    (repId !== undefined && repId !== null && !isAskUuid(repId))
  )
    throw new AskContextError("Invalid question scope or representative", 400);
  return {
    kind: scope.kind as AskScope["kind"],
    ...(scope.id ? { id: String(scope.id).toLowerCase() } : {}),
  };
}

// Only the caller's authenticated, RLS-bound client may be supplied here.
type RepQuery = {
  eq(column: string, value: string): RepQuery;
  maybeSingle(): PromiseLike<{ data: { id: string } | null; error: unknown }>;
};
type AccessClient = {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  from(table: string): {
    select(columns: string): RepQuery;
  };
};

/** Personal means the signed-in rep, including for managers; it never means all visible reps. */
export async function authorizeAskContext(
  client: AccessClient,
  orgId: string,
  userId: string,
  scope: AskScope,
  requestedRep?: string | null,
) {
  const { data: verified, error: assuranceError } = await client.rpc("coaching_session_verified");
  if (assuranceError) throw new AskContextError("Account verification could not be checked", 503);
  if (verified !== true)
    throw new AskContextError("Complete account verification before continuing", 403);

  let repId = requestedRep?.toLowerCase();
  if (scope.kind === "personal") {
    const { data: rep, error } = await client
      .from("reps")
      .select("id")
      .eq("organization_id", orgId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new AskContextError("Personal scope could not be checked", 503);
    if (!rep || (repId && repId !== rep.id))
      throw new AskContextError("A linked personal representative is required", 403);
    repId = rep.id;
  } else if (repId) {
    const { data: allowed, error } = await client.rpc("coaching_can_view_rep", {
      org: orgId,
      rep: repId,
    });
    if (error) throw new AskContextError("Representative access could not be checked", 503);
    if (allowed !== true) throw new AskContextError("Representative access required", 403);
  }
  if (scope.kind === "call") {
    const { data: allowed, error } = await client.rpc("coaching_can_view_call", {
      org: orgId,
      target: scope.id,
    });
    if (error) throw new AskContextError("Call access could not be checked", 503);
    if (allowed !== true) throw new AskContextError("Call evidence is unavailable", 404);
  }
  return { repId, scopeKey: askScopeKey(scope, repId) };
}
