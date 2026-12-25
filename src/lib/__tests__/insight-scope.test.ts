import { it, expect } from "vitest";
import {
  insightScope,
  requireSummary,
} from "../../../supabase/functions/_shared/coaching/insight-scope";
it("requests key moments and adherence only when those inputs exist", () => {
  for (const playbook of [true, false])
    for (const moments of [true, false]) {
      const result = insightScope(playbook, moments, ["A"]);
      expect(!!result.properties.playbook_adherence).toBe(playbook);
      expect(!!result.properties.key_moments).toBe(moments);
      expect(result.required).toEqual(Object.keys(result.properties));
    }
});
it("cannot mark a missing summary complete", () => {
  for (const malformed of [undefined, {}, { summary: " " }, { summary: 42 }])
    expect(() => requireSummary(malformed)).toThrow();
  const actual = { summary: "A discovery call.", objections: [] };
  expect(requireSummary(actual)).toBe(actual);
});
