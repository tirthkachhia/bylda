import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Go, Notice, Section } from "../primitives";
import { Position, BehaviorIcon } from "../visualizations";
import { behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { core } from "@/lib/bylda-v2/coaching";
import { landscapeFingerprint, landscapeQuery } from "@/lib/bylda-v2/landscape";
import { repsQuery } from "@/lib/queries";
import { QueryState } from "./QueryState";
import { HomeBehaviorInspector } from "./HomeBehaviorInspector";
export function TeamLandscape({ days: period }: { days?: number }) {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!,
    reps = useQuery(repsQuery(c.organizationId));
  const [visible, setVisible] = useState(10);
  const [selected, setSelected] = useState<{
    repId: string;
    behavior: BehaviorKey;
    trigger: HTMLButtonElement;
  } | null>(null);
  const matchingPeople = (reps.data ?? []).filter(
    (rep) => !sourceFilter?.repId || rep.id === sourceFilter.repId,
  );
  const people = matchingPeople.slice(0, visible);
  const days = period ?? sourceFilter?.days ?? 60;
  const samples = useQueries({
    queries: people.map((p) => landscapeQuery(c.organizationId, p.id, days)),
  });
  const team = useQuery(landscapeQuery(c.organizationId, null, days));
  const selectedIndex = people.findIndex((person) => person.id === selected?.repId);
  return (
    <Section
      title="By rep"
      meta="Done out of total chances"
      action={<Go area="intelligence">All behaviors</Go>}
    >
      <QueryState pending={reps.isPending} error={reps.error} retry={reps.refetch}>
        <div className="b2-table-scroll b2-landscape">
          <table>
            <thead>
              <tr>
                <th>Representative</th>
                {core.map((key) => (
                  <th key={key}>
                    <BehaviorIcon behavior={key} />
                    {behaviorLabels[key]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p, i) => (
                <tr key={p.id}>
                  <th>
                    <button
                      className="b2-text-button"
                      onClick={() => go("people", "dossier", p.id, { repId: p.id })}
                    >
                      {p.name}
                    </button>
                  </th>
                  {core.map((key) => (
                    <td key={key} data-label={behaviorLabels[key]}>
                      <button
                        className="b2-cell-button"
                        aria-label={`${p.name}, ${behaviorLabels[key]}`}
                        aria-haspopup="dialog"
                        aria-expanded={selected?.repId === p.id && selected.behavior === key}
                        disabled={samples[i]?.isPending}
                        onClick={(event) =>
                          setSelected({
                            repId: p.id,
                            behavior: key,
                            trigger: event.currentTarget,
                          })
                        }
                      >
                        <Position
                          value={landscapeFingerprint(samples[i]?.data)[key]}
                          color={key}
                          comparison={(() => {
                            const current = landscapeFingerprint(team.data)[key];
                            return current ? current.observed / current.eligible : undefined;
                          })()}
                        />
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!people.length && <Notice>No representatives are linked to this workspace yet.</Notice>}
        {samples.some((q) => q.isError) && (
          <Notice>
            Some behavior measurements could not load.{" "}
            <Action
              onClick={() =>
                samples.forEach((q) => {
                  if (q.isError) void q.refetch();
                })
              }
            >
              Retry measurements
            </Action>
          </Notice>
        )}
        {visible < matchingPeople.length && (
          <Action onClick={() => setVisible((n) => n + 10)}>Show more representatives</Action>
        )}
        <p className="b2-meta">The dot shows the rep’s rate. The tick shows the team’s rate.</p>
      </QueryState>
      {selected && selectedIndex >= 0 && (
        <HomeBehaviorInspector
          rep={people[selectedIndex]}
          behavior={selected.behavior}
          sample={samples[selectedIndex]?.data?.find((row) => row.behavior === selected.behavior)}
          team={team.data?.find((row) => row.behavior === selected.behavior)}
          trigger={selected.trigger}
          onClose={() => setSelected(null)}
        />
      )}
    </Section>
  );
}
