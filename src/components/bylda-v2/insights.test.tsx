import { describe, it, expect } from "vitest";
import { clean } from "@/lib/bylda-v2/coaching";
import { callName, lengthLabel } from "@/lib/bylda-v2/call-display";
import type { CoachingCall } from "@/lib/coaching/calls";

describe("call presentation", () => {
  it("removes the preposition with inline turn references", () => {
    expect(clean("At turn 7, the buyer hesitated, but in turn 8 the rep continued.")).toBe(
      "The buyer hesitated, but the rep continued.",
    );
    expect(clean("The buyer agreed (turns 24–25).")).toBe("The buyer agreed.");
  });
  it("distinguishes imports with the same rep and date", () => {
    const call = {
      id: "000000-123abc",
      repName: "Ben",
      created_at: "2026-10-01",
      duration: null,
    } as CoachingCall;
    expect(callName(call)).toBe("Call #123ABC");
    expect(callName({ ...call, id: "000000-ab4567" })).not.toEqual(callName(call));
    expect(lengthLabel(call)).toEqual("Unknown");
    expect(lengthLabel({ ...call, duration: 430 })).toEqual("7:10");
  });
});
