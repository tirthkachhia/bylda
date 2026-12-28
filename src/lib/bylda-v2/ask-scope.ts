import type { QuestionScope } from "@/lib/coaching/ask-workspace";
import type { Role } from "./types";
import { isAskUuid, parseAskScope } from "../../../supabase/functions/_shared/coaching/ask-context";

export function storedAskScope(key: string, manager: boolean, ownRep: string | null) {
  const [kind, record, rep, marker, id, ...rest] = key.split(":");
  if (
    rest.length ||
    rep === undefined ||
    (marker !== undefined && (marker !== "thread" || !isAskUuid(id)))
  )
    return;
  try {
    parseAskScope({ kind, id: record || undefined }, rep || undefined);
  } catch {
    return;
  }
  // Never reinterpret an unavailable thread as a broader workspace search.
  if (kind === "personal") {
    if (!rep || (ownRep && rep !== ownRep)) return;
    return { scope: "personal:" + rep, id };
  }
  if (!manager && (rep !== ownRep || !["call", "report"].includes(kind))) return;
  if (manager && rep && kind !== "calls") return;
  const target = record || rep;
  return { scope: target ? kind + ":" + target : kind, id };
}
export function contextScope(
  role: Role,
  personalId: string,
  area: string,
  id?: string,
  repId?: string,
) {
  if (id && (area === "call" || area === "report"))
    return `${area}:${id} · ${role === "manager" ? "authorized workspace" : "own and shared evidence"}`;
  if (role === "representative") return `personal:${personalId} · own and shared evidence`;
  if (repId && ["calls", "home", "intelligence", "prospects"].includes(area))
    return `calls:${repId} · Selected representative`;
  return `${area === "calls" || area === "reports" ? area : "workspace"} · Authorized retained evidence`;
}
export function questionScope(scope: string, manager: boolean): QuestionScope & { repId?: string } {
  const token = scope.split(" · ")[0];
  if (token === "personal" || token.startsWith("personal:")) return { kind: "personal" };
  for (const kind of ["call", "report"] as const)
    if (token.startsWith(`${kind}:`) && token.length > kind.length + 1)
      return { kind, id: token.slice(kind.length + 1) };
  if (!manager) return { kind: "personal" };
  if (token.startsWith("calls:")) return { kind: "calls", repId: token.slice("calls:".length) };
  return { kind: token === "calls" || token === "reports" ? token : "workspace" };
}
