import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: (q: { queryKey: unknown[] }) => {
    if (q.queryKey[0] === "behavior-events")
      return {
        isPending: false,
        data: [{ id: "event", assessment: { occurrence_key: "moment", opportunity: "eligible" } }],
      };
    if (q.queryKey[0] === "behavior-feedback") return { isPending: false, data: [] };
    return { isPending: false, data: undefined };
  },
}));
import { CallDetail, type DetailTab } from "../../components/app/coaching/CallDetail";
import type { CoachingCall } from "../coaching/calls";
import type { BehaviorAnalysis, Evidence } from "../coaching/types";
import { normalizeBehavior } from "../../../supabase/functions/_shared/coaching/behavior-intelligence";
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
Element.prototype.scrollIntoView = vi.fn();
const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
afterEach(() => {
  act(() => root.unmount());
  root = createRoot(host);
});
const turns: Evidence[] = [
  { turn_id: 0, speaker: "rep", text: "What matters most?", start_s: 0, end_s: 1 },
  { turn_id: 1, speaker: "customer", text: "A safe rollout.", start_s: null, end_s: null },
];
const base = normalizeBehavior({}, turns);
const analysis: BehaviorAnalysis = {
  ...base,
  events: [
    {
      occurrence_key: "moment",
      family: "discovery_recommendation",
      stage: "discovery",
      opportunity: "eligible",
      result: "strength",
      context: "Buyer evaluating rollout",
      rep_behavior: "Asked about priorities",
      buyer_reaction: "Named safe rollout",
      observed_progression: "Need clarified",
      interpretation: "Recommendation can address rollout",
      alternative_explanation: "Existing evaluation may have shaped answer",
      coaching_action: "Ask this question again",
      resolution: "unknown",
      confidence: "medium",
      playbook_relationship: "unknown",
      limitations: ["No external outcome verified"],
      context_evidence: [],
      rep_evidence: [turns[0]],
      buyer_evidence: [turns[1]],
    },
  ],
};
const call: CoachingCall = {
  id: "call",
  rep_id: "rep",
  contact_id: null,
  lead_id: null,
  provider: null,
  direction: "outbound",
  status: "completed",
  duration: 30,
  disposition: null,
  started_at: null,
  created_at: "2026-10-20",
  coaching_stage: "analyzed",
  coaching_error: null,
  audio_path: null,
  contactName: "Prospect",
  company: "Company",
  dealName: null,
  transcript: "CHANGED CURRENT TRANSCRIPT",
  segments: [],
  insight: { id: "insight", summary: "Summary", sales_profile: null, vertical_insights: {} },
};
describe("snapshot call review", () => {
  it("shows scored steps without an empty code or a misleading missing-playbook heading", () => {
    const sourceAnalysis = {
      ...analysis,
      execution: {
        playbook: null,
        items: [
          {
            code: null,
            guideline: "Identify the buyer",
            status: "followed",
            note: "Asked about priorities.",
            evidence_quote: turns[0].text,
            source_evidence: turns,
          },
        ],
      },
    };
    const onTab = vi.fn();
    act(() =>
      root.render(
        <CallDetail
          call={call}
          presentation="workspace"
          tab="methodology"
          sourceState="ready"
          sourceAnalysis={sourceAnalysis}
          sourceRunId="run"
          sourceTurns={turns}
          onTab={onTab}
        />,
      ),
    );
    expect(host.querySelector(".call-playbook h2")?.textContent).toBe("Playbook review");
    expect(host.querySelector(".playbook-step h3")?.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(host.querySelector(".playbook-step h3")?.textContent).toBe("Identify the buyer");
    const links = host.querySelectorAll<HTMLButtonElement>(".call-sources button");
    expect(links[0].textContent).toBe("0:00");
    expect(links[1].textContent).toBe("Time unknown");
    act(() => links[0].click());
    expect(onTab).toHaveBeenCalledWith("transcript");
  });

  it("opens Share for the retained turn linked from a Home inspector", () => {
    act(() =>
      root.render(
        <CallDetail
          call={call}
          presentation="workspace"
          tab="transcript"
          onTab={vi.fn()}
          sourceState="ready"
          sourceTurns={turns}
          workspaceSource="canonical"
          sourceRunId="stored-run"
          highlightedTurnId={1}
          openShare
        />,
      ),
    );
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Call share link"]')!;
    const url = new URL(input.value);
    expect(url.pathname).toBe("/app/v2");
    expect(url.searchParams.get("id")).toBe(call.id);
    expect(url.searchParams.get("view")).toBe("canonical:stored-run:1");
  });
  it("separates workspace observations, actionable coaching, and exact transcript sources", () => {
    function Review() {
      const [tab, setTab] = useState<DetailTab>("summary");
      return (
        <CallDetail
          call={call}
          presentation="workspace"
          tab={tab}
          onTab={setTab}
          sourceState="ready"
          sourceTurns={turns}
          sourceAnalysis={analysis}
          sourceRunId="run"
          behaviorSupplement={<p>Canonical behavior metrics</p>}
        />
      );
    }
    act(() => root.render(<Review />));
    expect(host.textContent).not.toContain("Bylda summary");
    expect(host.textContent).toContain("Canonical behavior metrics");
    expect(host.textContent).not.toContain("Ask this question again");
    const tabs = [...host.querySelectorAll<HTMLButtonElement>("nav button")];
    expect(tabs.map((t) => t.textContent)).toEqual(["Review", "Transcript"]);
    act(() => tabs[1].click());
    expect(host.querySelector('[data-source-turn="1"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Canonical behavior metrics");
    act(() => tabs[0].click());
    expect(host.textContent).toContain("Canonical behavior metrics");
  });
  it("permits a saved-transcript retry for unconfirmed old processing while blocking a fresh job", async () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    act(() =>
      root.render(
        <CallDetail
          call={{
            ...call,
            coaching_stage: "analyzing",
            coaching_updated_at: new Date().toISOString(),
          }}
          tab="summary"
          onTab={vi.fn()}
          onReanalyze={retry}
        />,
      ),
    );
    expect(
      Array.from(host.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("Re-analyze"),
      )?.disabled,
    ).toBe(true);
    act(() =>
      root.render(
        <CallDetail
          call={{
            ...call,
            coaching_stage: "analyzing",
            coaching_updated_at: "2026-10-01T00:00:00Z",
          }}
          tab="summary"
          onTab={vi.fn()}
          onReanalyze={retry}
        />,
      ),
    );
    expect(host.textContent).toContain("no recent progress confirmation");
    const button = Array.from(host.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Re-analyze"),
    )!;
    expect(button.disabled).toBe(false);
    const dialogButton = (label: string) =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
        (b) => b.textContent === label,
      )!;
    await act(async () => button.click());
    expect(retry).not.toHaveBeenCalled();
    await act(async () => dialogButton("Cancel").click());
    expect(retry).not.toHaveBeenCalled();
    await act(async () => button.click());
    await act(async () => dialogButton("Run analysis").click());
    expect(retry).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledWith(call.id);
  });
  it("shows the key reading first and preserves the retained context on demand", () => {
    act(() =>
      root.render(
        <CallDetail
          call={call}
          tab="summary"
          onTab={vi.fn()}
          sourceState="ready"
          sourceTurns={turns}
          sourceAnalysis={analysis}
          sourceRunId="run"
        />,
      ),
    );
    expect(host.textContent).not.toContain("CHANGED CURRENT TRANSCRIPT");
    expect(host.textContent).toContain("What matters most?");
    const labels = [...host.querySelectorAll("dt")].map((e) => e.textContent);
    expect(labels.slice(-3)).toEqual(["Rep behavior", "Buyer reaction", "Sales interpretation"]);
    const details = Array.from(host.querySelectorAll("details")).find(
      (item) => item.querySelector("summary")?.textContent === "Context and limitations",
    )!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain(analysis.events[0].context);
    expect(details.textContent).toContain(analysis.events[0].observed_progression);
    expect(host.textContent).toContain("Ask this question again");
  });
  it("withholds action recommendations for low-confidence moments", () => {
    act(() =>
      root.render(
        <CallDetail
          call={call}
          tab="summary"
          onTab={vi.fn()}
          sourceState="ready"
          sourceTurns={turns}
          sourceAnalysis={{
            ...analysis,
            events: analysis.events.map((e) => ({ ...e, confidence: "low" })),
          }}
          sourceRunId="run"
        />,
      ),
    );
    expect(host.textContent).not.toContain("Ask this question again");
    expect(host.textContent).toContain("Observe and review before acting");
  });
  it("does not substitute the current transcript when the retained source is missing", () => {
    act(() =>
      root.render(
        <CallDetail call={call} tab="transcript" onTab={vi.fn()} sourceState="unavailable" />,
      ),
    );
    expect(host.textContent).not.toContain("CHANGED CURRENT TRANSCRIPT");
    expect(host.textContent).toContain("Another transcript has not been substituted");
  });
  it("can highlight source evidence with no known timestamp", () => {
    const onTab = vi.fn();
    act(() =>
      root.render(
        <CallDetail
          call={call}
          tab="summary"
          onTab={onTab}
          sourceState="ready"
          sourceTurns={turns}
          sourceAnalysis={analysis}
          sourceRunId="run"
        />,
      ),
    );
    const unknown = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === "Time unknown",
    );
    expect(unknown?.disabled).toBe(false);
    act(() => unknown?.click());
    expect(host.querySelector('[data-source-turn="1"]')?.getAttribute("aria-current")).toBe("true");
  });
  it("opens the matching reasoning chain when a retained timeline event is selected", () => {
    const second = {
      ...analysis.events[0],
      occurrence_key: "second",
      family: "objection_resolution" as const,
      rep_behavior: "Clarified the training objection",
    };
    act(() =>
      root.render(
        <CallDetail
          call={call}
          tab="summary"
          onTab={vi.fn()}
          sourceState="ready"
          sourceTurns={turns}
          sourceAnalysis={{ ...analysis, events: [...analysis.events, second] }}
          sourceRunId="run"
        />,
      ),
    );
    expect(host.textContent).not.toContain("Clarified the training objection");
    const event = [...host.querySelectorAll("button")].find((b) =>
      b.title.includes("objection resolution"),
    )!;
    act(() => event.click());
    expect(host.textContent).toContain("Clarified the training objection");
    expect(host.querySelector('[data-source-turn="0"]')?.getAttribute("aria-current")).toBe("true");
  });
});
