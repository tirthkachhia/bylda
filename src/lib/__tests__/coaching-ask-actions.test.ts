import { describe, expect, it } from "vitest";
import {
  askActionKind,
  proposedAskAction,
} from "../../../supabase/functions/_shared/coaching/ask-actions";
const definitions = [
  {
    id: "definition",
    label: "Objection clarification",
    behavior_key: "clarification",
    minimum_events: 5,
  },
  { id: "other", label: "Active listening", behavior_key: "listening", minimum_events: 5 },
];
const representatives = [
  { id: "jordan", name: "Jordan Richards" },
  { id: "priya", name: "Priya Shah" },
];
describe("explicit reviewed Ask action proposals", () => {
  it("prepares only a bounded review payload from approved definitions and exact authorized names", () => {
    expect(
      proposedAskAction(
        "Please create a clarification objective for Jordan Richards",
        definitions,
        representatives,
      ),
    ).toEqual({
      kind: "assign-objective",
      input: { definitionId: "definition", participantIds: ["jordan"], targetEligible: 20 },
    });
  });
  it.each([
    "How can I create an objective?",
    "Do not create a clarification objective for Jordan Richards",
    "Never create a clarification monitor for Jordan Richards",
    '"Create a clarification objective for Jordan Richards"',
    "Create a clarification monitor below 80% for Jordan Richards",
  ])(
    "does not infer an executable intent from discussion, negation, quotation or custom numeric conditions: %s",
    (question) => {
      expect(askActionKind(question)).toBeNull();
    },
  );
  it("requires an unambiguous approved definition and participant", () => {
    for (const question of [
      "Create a clarification and listening objective for Jordan Richards",
      "Create a clarification objective for unknown person",
      "Create a winning behavior objective for Jordan Richards",
    ])
      expect(proposedAskAction(question, definitions, representatives)).toBeNull();
  });
  it("does not relabel a named peer as the personal representative", () => {
    expect(
      proposedAskAction(
        "Create a clarification objective to Priya Shah",
        definitions,
        representatives,
        "jordan",
      ),
    ).toBeNull();
    expect(
      proposedAskAction("Create my clarification monitor", definitions, representatives, "jordan")
        ?.input.participantIds,
    ).toEqual(["jordan"]);
  });
});
