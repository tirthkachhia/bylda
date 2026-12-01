import { useState } from "react";
import { behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { useWorkspace } from "./context";
import { Action, Empty, Go, Modal, Notice, Section } from "./primitives";
import { Position } from "./visualizations";
const examples = [
  {
    title: "Clarifying a price concern",
    source: "Alex Morales · Cedar · 12:15",
    status: "Approved · shared with team",
    quote: "Compared with what you have today, or something you were quoted?",
    approved: true,
  },
  {
    title: "Summarizing before quoting",
    source: "Sarah Lin · Birch · 07:40",
    status: "Approved · shared with team",
    quote: "So the main thing is keeping your doctor, and a payment you can predict?",
    approved: true,
  },
  {
    title: "Confirming the next step",
    source: "Priya Kapoor · Delta · 18:02",
    status: "In review",
    quote: "Thursday at four, and you will have your medication list?",
    approved: false,
  },
];
export function KnowledgeCollections() {
  const { data, role, service, location } = useWorkspace();
  const [example, setExample] = useState<(typeof examples)[number] | null>(null);
  if (service.mode !== "demo")
    return <Empty title="This knowledge collection has not been connected" />;
  if (location.view === "winning-examples")
    return (
      <>
        <div className="b2-toolbar">
          <Go area="knowledge">Knowledge</Go>
          <h1>Winning examples</h1>
        </div>
        <Notice>
          Illustrative quotations supplied by the design; original recordings are not linked.
          Approval is review status, not proof of effectiveness.
        </Notice>
        {examples
          .filter((e) => role === "manager" || e.approved)
          .map((e) => (
            <section key={e.title} className="b2-example-row">
              <div>
                <h2>{e.title}</h2>
                <p className="b2-meta">{e.source}</p>
                <p>{e.status}</p>
              </div>
              <blockquote className="b2-editorial">“{e.quote}”</blockquote>
              <Action onClick={() => setExample(e)}>Review example</Action>
            </section>
          ))}
        <p className="b2-meta">
          The representative is asked before an example from their call is shared.
        </p>
        <Modal
          title={example?.title ?? "Example"}
          description={example?.source}
          open={example !== null}
          onClose={() => setExample(null)}
        >
          <blockquote>“{example?.quote}”</blockquote>
          <p>{example?.status}</p>
          <Action disabled>Recording unavailable</Action>
          <Notice>
            This excerpt belongs to a separate design specimen. No unrelated call or audio is
            substituted.
          </Notice>
        </Modal>
      </>
    );
  const steps: [string, BehaviorKey][] = [
    ["Understand the situation", "discovery"],
    ["Summarize before quoting", "listening"],
    ["Understand every concern first", "clarification"],
    ["Agree the next step and time", "next-step"],
  ];
  return (
    <>
      <div className="b2-toolbar">
        <Go area="knowledge">Knowledge</Go>
        <h1>Northline sales methodology</h1>
        <span className="b2-meta">v2 · approved Oct 4 · owner Taylor Brooks · illustrative</span>
      </div>
      <div className="b2-intelligence-layout">
        <div>
          {steps.map(([title, key], i) => (
            <Section
              title={`${i + 1} · ${title}`}
              key={key}
              action={
                <Go area="intelligence" view="behavior-detail" id={key}>
                  Inspect behavior
                </Go>
              }
            >
              <p className="b2-meta">Behavior: {behaviorLabels[key]}</p>
              <Position value={role === "manager" ? (data.teamFingerprint?.[key] ?? null) : null} />
              {key === "clarification" && role === "manager" && (
                <p>Breaks down here · inspect the eligible situations before coaching.</p>
              )}
            </Section>
          ))}
        </div>
        <aside className="b2-inspector">
          <Section title="Method and observed behavior">
            <p>
              Each step is linked to a behavior definition. A step without one is shown as not
              measured.
            </p>
            <Notice>
              Observed frequency does not establish whether the method caused an outcome.
            </Notice>
            {role === "manager" && (
              <Go area="knowledge" view="edit" id="northline-methodology">
                Propose a change
              </Go>
            )}
            <Go area="knowledge" view="version-history" id="northline-methodology">
              Version history
            </Go>
          </Section>
        </aside>
      </div>
    </>
  );
}
