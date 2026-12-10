import { useQuery } from "@tanstack/react-query";
import { AudioLines, ChevronRight, GitBranch, ListTree, Waypoints } from "lucide-react";
import { canonicalExplorerQuery } from "@/lib/bylda-v2/canonical";
import { repsQuery } from "@/lib/queries";
import { useWorkspace } from "../context";
import { Go } from "../primitives";

export function LiveIntelligenceDirectory() {
  const { service, sourceFilter, go } = useWorkspace();
  const context = service.context!;
  const canonical = useQuery(
    canonicalExplorerQuery(context.organizationId, {
      days: sourceFilter?.days ?? 60,
      repId: context.manager ? sourceFilter?.repId : context.representativeId,
    }),
  );
  const reps = useQuery({ ...repsQuery(context.organizationId), enabled: context.manager });
  const cards = [
    {
      area: "intelligence",
      view: "behavior",
      title: "Behavioral intelligence",
      description: "Behaviors, patterns, sequences and outcome associations",
      metric: canonical.data ? `${canonical.data.eligibleCalls} calls with eligible evidence` : "",
      icon: Waypoints,
      color: "purple",
    },
    ...(context.manager
      ? [
          {
            area: "people",
            title: "People intelligence",
            description: "Representative profiles, comparison and progress",
            metric: reps.data ? `${reps.data.length} representative profiles` : "",
            icon: AudioLines,
            color: "blue",
          } as const,
        ]
      : []),
    {
      area: "prospects",
      title: "Prospect intelligence",
      description: "Buyer concerns, motivations, objections and responses",
      icon: GitBranch,
      color: "teal",
    },
    {
      area: "knowledge",
      title: "Knowledge intelligence",
      description: "Evidence, reviewed examples and playbooks",
      icon: ListTree,
      color: "green",
    },
  ] as const;
  return (
    <section className="b2-intelligence-directory">
      <header>
        <h1>What do you want to understand?</h1>
        <Go area="intelligence" view="patterns">
          Suggested patterns
        </Go>
      </header>
      <div className="b2-intelligence-directory-grid">
        {cards.map(({ icon: Icon, ...card }) => (
          <button
            key={card.area}
            type="button"
            className="b2-intelligence-destination"
            data-tone={card.color}
            onClick={() => go(card.area, "view" in card ? card.view : undefined)}
          >
            <span className="b2-directory-dot" aria-hidden="true" />
            <span className="b2-directory-card-title">{card.title}</span>
            <Icon className="b2-directory-icon" size={23} strokeWidth={1.6} aria-hidden="true" />
            <span className="b2-directory-description">{card.description}</span>
            {"metric" in card && card.metric && (
              <span className="b2-directory-metric">{card.metric}</span>
            )}
            <ChevronRight className="b2-directory-chevron" size={16} aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  );
}
