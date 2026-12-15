import { useQuery } from "@tanstack/react-query";
import { isAskUuid } from "../../../../supabase/functions/_shared/coaching/ask-context";
import { useWorkspace } from "../context";
import { IntelligenceNav } from "../Intelligence";
import { BehaviorIcon } from "../visualizations";
import { Go, Section } from "../primitives";
import { canonicalExplorerQuery } from "@/lib/bylda-v2/canonical";
import { behaviorLabels } from "@/lib/bylda-v2/types";
import { counts, ranked, comparable, guidance } from "@/lib/bylda-v2/coaching";
import { QueryState } from "./QueryState";

export function LiveBehavioral() {
  const { location, service, sourceFilter } = useWorkspace(),
    c = service.context!;
  return (
    <>
      <IntelligenceNav />
      <BehaviorTable
        repId={
          c.manager
            ? isAskUuid(location.id)
              ? location.id
              : sourceFilter?.repId
            : c.representativeId
        }
      />
    </>
  );
}
export function BehaviorTable({ repId }: { repId?: string | null }) {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!;
  const q = useQuery(
    canonicalExplorerQuery(c.organizationId, { days: sourceFilter?.days ?? 60, repId }),
  );
  const rows = ranked(q.data?.rows);
  return (
    <QueryState pending={q.isPending} error={q.error} retry={q.refetch}>
      <Section
        title="Behaviors"
        meta="Done out of total chances · lowest rate first"
        action={c.manager ? <Go area="people">By rep</Go> : undefined}
      >
        {rows.map((row) => (
          <div className="b2-review-row" key={row.behavior}>
            <BehaviorIcon behavior={row.behavior} />
            <div>
              <h3>{behaviorLabels[row.behavior]}</h3>
              <p>{guidance[row.behavior as keyof typeof guidance].question}</p>
              {comparable(row) && (
                <p>
                  Previous period · {counts(row.previous)} → {counts(row.current)}
                </p>
              )}
            </div>
            <button
              className="b2-link"
              disabled={!row.current.eligible}
              onClick={() =>
                go("calls", undefined, undefined, {
                  repId: repId ?? undefined,
                  behavior: row.behavior,
                })
              }
            >
              {counts(row.current)}{" "}
              {row.current.eligible
                ? " · " + row.current.calls + (row.current.calls === 1 ? " call" : " calls")
                : ""}
            </button>
            {row.current.eligible > row.current.observed && (
              <Go area="development" view={"create:" + row.behavior} id={repId ?? undefined}>
                Plan coaching
              </Go>
            )}
          </div>
        ))}
        <p className="b2-meta">
          One call can include several chances. Changes need the same reps and at least 15 chances
          across 3 calls in each period.
        </p>
      </Section>
    </QueryState>
  );
}
