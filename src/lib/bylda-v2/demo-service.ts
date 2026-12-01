import { createDemoData } from "./fixtures";
import type { FrontendService, ActionConfirmation, AskMessage, Role } from "./types";
/** No network, authentication, email, upload, billing, or storage writes. Per-instance memory only. */
export function createDemoService(role: Role = "manager"): FrontendService {
  const data = createDemoData();
  const executions = new Map<string, ActionConfirmation>();
  return {
    mode: "demo",
    async load(signal) {
      signal?.throwIfAborted();
      const scoped = structuredClone(data);
      if (role === "representative") {
        scoped.teamFingerprint = null;
        scoped.investigations = undefined;
        scoped.administration = undefined;
        scoped.people = scoped.people.filter((p) => p.id === "jordan");
        scoped.conversations = scoped.conversations.filter(
          (c) => c.representativeId === "jordan" || c.shared,
        );
        scoped.patterns = [];
        scoped.concerns = [];
        scoped.reports = scoped.reports.filter(
          (r) => r.scope === "personal" && r.ownerId === "jordan",
        );
        scoped.objectives = scoped.objectives.filter(
          (o) =>
            !o.illustrativeReview &&
            o.participantIds.length === 1 &&
            o.participantIds[0] === "jordan",
        );
        scoped.findings = scoped.findings.map((f) => ({
          ...f,
          level: "observed",
          measurement: scoped.people[0].fingerprint.clarification!,
        }));
      }
      return scoped;
    },
    async ask(messages, scope, signal) {
      signal?.throwIfAborted();
      const question = messages.at(-1)?.content.toLowerCase() ?? "";
      const action = /assign|monitor|create.*objective/.test(question);
      const insufficient = /revenue|cause|why.*declin|personality|predict/.test(question);
      const reply: AskMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        scope,
        content: insufficient
          ? "The cause is not established. Clarification was observed in 8 of 26 eligible situations. These observational counts cannot establish causation or predict revenue."
          : "Clarification was observed in 8 of 26 eligible situations. Representatives answered before clarifying in 18 of 26 situations. Inspect the supporting exchange before deciding what to practice.",
        evidenceIds: ["acme-546", "acme-558", "acme-584"],
        snapshot: {
          id: "clarification",
          kind: "comparison",
          title: "Objection clarification investigation",
          evidenceIds: ["acme-546"],
        },
      };
      if (role === "representative")
        reply.content = insufficient
          ? "The cause is not established. You clarified 2 of 6 eligible objections. This small personal sample cannot establish causation or predict revenue."
          : "You clarified 2 of 6 eligible objections. Review your Acme exchange before choosing what to practice. Only your own evidence and explicitly shared examples are available.";
      if (action)
        reply.action = {
          id: crypto.randomUUID(),
          kind: question.includes("monitor") ? "monitor" : "assign-objective",
          status: "review",
          idempotencyKey: crypto.randomUUID(),
          summary: "Clarify before answering · Jordan Richards · next 6 eligible situations",
          version: 1,
        };
      if (reply.snapshot) {
        if (/fingerprint|profile/.test(question))
          reply.snapshot = {
            ...reply.snapshot,
            kind: "fingerprint",
            title: "Observed behavioral profile",
          };
        else if (/timeline|moment|exchange/.test(question))
          reply.snapshot = {
            ...reply.snapshot,
            kind: "timeline",
            title: "Acme · summarized evidence sequence",
          };
        else if (/report|publication/.test(question))
          reply.snapshot = {
            ...reply.snapshot,
            kind: "report",
            title: "Weekly behavioral intelligence",
            id: "weekly-jordan-2026-11-29",
          };
      }
      return reply;
    },
    async saveObjective(objective, expectedVersion) {
      const current = data.objectives.find((o) => o.id === objective.id);
      if (current && current.version !== expectedVersion)
        throw new Error("The objective changed. Reload it before saving.");
      const index = data.objectives.findIndex((o) => o.id === objective.id);
      if (index < 0) data.objectives.push(structuredClone(objective));
      else data.objectives[index] = structuredClone(objective);
      return { mode: "demo", persisted: false, value: objective };
    },
    async execute(action) {
      const previous = executions.get(action.idempotencyKey);
      if (previous) return { mode: "demo", persisted: false, value: previous };
      if (action.status !== "review") throw new Error("Review this action before executing it.");
      const result = { ...action, status: "success" as const };
      executions.set(action.idempotencyKey, result);
      return { mode: "demo", persisted: false, value: result };
    },
    async checkAction(action) {
      return executions.get(action.idempotencyKey) ?? { ...action, status: "review" };
    },
  };
}
