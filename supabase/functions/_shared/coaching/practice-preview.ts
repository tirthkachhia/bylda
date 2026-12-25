import { emptySalesContext, screenedField, type SalesVersion } from "./sales-context.ts";

// Managers can try a short offer before setup. Never accept playbooks, wins,
// profile versions or other instructions on this path. Version zero is never persisted.
export function previewContext(offer: unknown): SalesVersion | null {
  if (
    typeof offer !== "string" ||
    offer.length > 120 ||
    !/^[\p{L}\p{M} &,'’/-]+$/u.test(offer) ||
    !screenedField(offer.trim())
  )
    return null;
  return {
    version: 0,
    context: {
      ...emptySalesContext,
      enabled: false,
      industry: "Sales discovery",
      offer: offer.trim(),
      goal: "Understand the buyer’s current process and priorities.",
    },
  };
}
