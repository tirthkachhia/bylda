import { it, expect, vi } from "vitest";
import {
  terraFirst,
  compactTranscript,
} from "../../../supabase/functions/_shared/coaching/terra-first";
import {
  currentPacket,
  terraOffer,
} from "../../../supabase/functions/_shared/coaching/terra-route";
import {
  pilotModel,
  reviewModel,
} from "../../../supabase/functions/_shared/pal/coaching-responses";
import type { Evidence } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
import type { PALCallOptions, PALResult } from "../../../supabase/functions/_shared/pal/types";
const rep: Evidence = {
  turn_id: 0,
  speaker: "rep",
  text: "How often do you run payroll?",
  start_s: null,
  end_s: null,
};
const buyer: Evidence = {
  ...rep,
  turn_id: 1,
  speaker: "customer",
  text: "We run it every Friday.",
};
const turns = [rep, buyer];
const card = {
  need: "Weekly payroll",
  coaching: "Ask how changes are handled.",
  next: "Open.",
  scenario: "We pay every Friday.",
  question: "How do you handle changes?",
  when: "If they use email",
  follow: "Who reviews those emails?",
  marks: "",
  evidence: [1, 0],
};
const audit = { issues: [], verified: [] };
function mock(first: unknown = card, review: unknown = audit) {
  return vi.fn(
    async (o: PALCallOptions) =>
      ({ model: o.model, toolResult: o.model === pilotModel ? first : review }) as PALResult,
  );
}
it("skips low-risk review and binds reuse to a cited buyer", async () => {
  const run = mock();
  const packet = await terraFirst(turns, "Payroll", run);
  expect(run).toHaveBeenCalledTimes(1);
  expect(packet.practice?.turn).toBe(1);
  expect(packet.ontology.outcome).toBe("unknown");
  const chunks = [{ complete: true, terra: packet }];
  expect(currentPacket(chunks, turns)?.shared).toBe(true);
  expect(currentPacket(chunks, [rep])).toBeNull();
  expect(currentPacket(chunks, [rep, { ...buyer, speaker: "rep" }])).toBeNull();
  expect(
    currentPacket([{ complete: true, terra: { ...packet, revision: "old" } }], turns),
  ).toBeNull();
});
it("requires independent supporting evidence before grading", async () => {
  const run = mock({ ...card, marks: "D+0/1" });
  const result = await terraFirst(turns, "Payroll", run);
  expect(run.mock.calls.map(([o]) => o.model)).toEqual([pilotModel, reviewModel]);
  expect(result.withheld).toBe(1);
  expect(result.observations).toEqual([]);
  const verified = [
    {
      supported: true,
      mark: "D+0/1",
      why: "Asked payroll frequency.",
      rep: rep.text,
      buyer: buyer.text,
      question: rep.text,
    },
  ];
  const supported = await terraFirst(
    turns,
    "Payroll",
    mock({ ...card, marks: "D+0/1" }, { issues: [], verified }),
  );
  expect(supported.observations[0]?.key).toBe("discovery");
  const wrong = await terraFirst(
    turns,
    "Payroll",
    mock(
      { ...card, marks: "D+0/1" },
      { issues: [], verified: [{ ...verified[0], buyer: "Every single day." }] },
    ),
  );
  expect(wrong.observations).toEqual([]);
});
it("does not accept an invented commitment or incomplete audit", async () => {
  const risky = { ...card, next: "Meeting confirmed." };
  const result = await terraFirst(
    turns,
    "Payroll",
    mock(risky, { ...audit, issues: [{ id: 1, field: "next", verdict: "contradicted" }] }),
  );
  expect(result.finding.next).toBe("No next action could be verified.");
  await expect(terraFirst(turns, "Payroll", mock(risky, {}))).rejects.toThrow("verification");
  await expect(terraFirst(turns, "Payroll", mock({ ...card, evidence: [52] }))).rejects.toThrow(
    "evidence",
  );
});
it("preserves negation and original IDs and blocks outreach after opt-out", async () => {
  const source = [rep, { ...buyer, text: "Um, do not call me again." }];
  expect(compactTranscript(source)).toContain("1B do not call me again.");
  expect((await terraFirst(source, "Payroll", mock())).practice).toBeNull();
});
it("separates fallback offers without persisting their text in the cache key", async () => {
  const a = await terraOffer(null, "Payroll");
  expect(a?.key).toHaveLength(64);
  expect((await terraOffer(null, "Timecards"))?.key).not.toBe(a?.key);
  expect(await terraOffer(null, "person@example.com")).toBeNull();
});

it("accepts unanimous approvals and withholds missing or conflicting verdicts", async () => {
  const next = "Rep will email the buyer.";
  const proposal = { ...card, next };
  const yes = { id: 1, field: "next", verdict: "supported" };
  const no = { ...yes, verdict: "contradicted" };
  const check = async (issues: unknown[]) =>
    (await terraFirst(turns, "Payroll", mock(proposal, { issues, verified: [] }))).finding.next;
  expect(await check([yes, yes])).toBe(next);
  for (const issues of [[], [no, yes], [yes, no]]) expect(await check(issues)).not.toBe(next);
  await expect(check([{ id: 0, field: "next", reason: "No error" }])).rejects.toThrow(
    "verification",
  );
});
