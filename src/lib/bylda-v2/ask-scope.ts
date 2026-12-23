import type { QuestionScope } from "@/lib/coaching/ask-workspace";
import type { Role } from "./types";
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
  if (area === "calls" && repId) return `calls:${repId} · Selected representative`;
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
