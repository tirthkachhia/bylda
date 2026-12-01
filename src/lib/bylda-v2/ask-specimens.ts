import type { AskMessage, Role, ActionStatus } from "./types";
/** Interactive initial states from canonical Ask frames. These are explicitly illustrative. */
export function askSpecimen(scenario: string, scope: string, role: Role): AskMessage[] {
  const actionView = /review|executing|done|failed|monitor/.test(scenario);
  const question = actionView
    ? scenario.includes("monitor")
      ? "Watch clarification and tell me if it stays low."
      : "Create an objective from this moment."
    : scenario.includes("cannot")
      ? "Which reps lose the most revenue to price?"
      : "Why is objection clarification declining?";
  const reply: AskMessage = {
    id: `specimen-${scenario}-answer`,
    role: "assistant",
    scope,
    content: scenario.includes("cannot")
      ? "I cannot answer that. Bylda has no revenue data for these calls. I can show observed price objections and recorded outcome coverage."
      : role === "representative"
        ? "You clarified 2 of 6 eligible objections. This personal sample cannot establish the cause of a change."
        : "Clarification fell from 12/28 to 8/26 eligible situations (−12.1 percentage points). Representatives answered before clarifying in 18 of 26 current opportunities. The cause of the decline is not established.",
    evidenceIds: scenario.includes("cannot") ? [] : ["acme-546", "acme-558", "acme-584"],
  };
  if (!actionView && !scenario.includes("cannot"))
    reply.snapshot = {
      id: "clarification",
      title: "Objection clarification investigation",
      kind: scenario.includes("investigation") ? "timeline" : "comparison",
      evidenceIds: reply.evidenceIds,
    };
  if (actionView) {
    const status: ActionStatus = scenario.includes("failed")
      ? "uncertain"
      : scenario.includes("executing")
        ? "executing"
        : /done|monitor-created/.test(scenario)
          ? "success"
          : "review";
    reply.action = {
      id: `specimen-${scenario}`,
      kind: scenario.includes("monitor") ? "monitor" : "assign-objective",
      status,
      idempotencyKey: `demo-${scenario}`,
      summary: "Clarify before answering · Jordan Richards · next 6 eligible situations",
      version: 1,
    };
    reply.content =
      status === "uncertain"
        ? "The save could not be confirmed. Check whether the objective exists before retrying; the server may have received the request."
        : status === "success"
          ? "Example successful state. No real objective or monitor was created."
          : status === "executing"
            ? "Illustrative execution state. No real job is running."
            : "Review before creating an objective. Jordan will see the objective on their Home; no separate message will be sent.";
  }
  return [
    {
      id: `specimen-${scenario}-question`,
      role: "user",
      content: question,
      scope,
      evidenceIds: [],
    },
    reply,
  ];
}
