import { expect, it } from "vitest";
import { rehearsalFocus } from "../../../supabase/functions/_shared/coaching/rehearsal-focus";
import { sourceTurns } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
function focus(dialogue: string, anchors: number[] = [], ids?: number[]) {
  const source = sourceTurns(null, dialogue);
  return rehearsalFocus(source, new Set(ids ?? source.map((t) => t.turn_id)), anchors);
}
it("routes only visible buyer evidence and returns no extra dialogue", () => {
  const x = focus(
    "Rep: How do you compare to them?\nBuyer: We see another charge on our statement.\nBuyer: Can the system integrate?",
    [0, 1, 2],
    [0, 1],
  );
  expect(x?.turns).toEqual({ serviceRecovery: [1] });
  expect(JSON.stringify(x)).not.toContain("our statement");
});
it("does not interpret missing answers or a masked email as missing meeting details", () => {
  const lines = "Rep: I sent an email.\nBuyer: I did not receive it.";
  expect(focus(lines, [], [1])).toBeUndefined();
  expect(focus(lines)?.turns).toEqual({ missingDelivery: [1] });
  expect(focus("Buyer: I didn't get an answer.")).toBeUndefined();
});
it("prioritizes shared extraction references and bounds navigation", () => {
  const x = focus(
    "Buyer: How do you compare to them?\nBuyer: Does this apply to me?\nBuyer: Call me next year.\nBuyer: Can we integrate the system?",
    [3],
  );
  expect(Object.keys(x!.turns)).toHaveLength(3);
  expect(Object.keys(x!.turns)[0]).toBe("workflow");
  expect(x?.turns.comparison).toEqual([0]);
  expect(x?.guidance).toContain("Stop rules");
});
it("keeps the most recent decision in a repeated topic", () => {
  const x = focus(Array(7).fill("Buyer: Do we qualify?").join("\n"), [0, 1, 2, 3]);
  expect(x?.turns.process).toEqual([2, 3, 6]);
});
it("uses buyer constraints and the cost question without treating a seller suggestion as buyer evidence", () => {
  const x = focus(
    "Rep: Are you shopping for a new platform?\nBuyer: Do I need to change how we do the year-end audit?\nBuyer: How much would a quote cover?",
    [1, 2],
  );
  expect(x?.turns.continuity).toEqual([1]);
  expect(x?.turns.comparisonScope).toEqual([2]);
  expect(x?.guidance).not.toContain("shopping for a new platform");
});
it("keeps workflow labels out of the writer when their source is unavailable", () => {
  expect(focus("Buyer: We're training on it currently.\nRep: What else?", [], [1])).toBeUndefined();
});
