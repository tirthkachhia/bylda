import { type CSSProperties, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useWorkspace } from "../context";
import { Action, Go, Notice, Section } from "../primitives";
import { Position, BehaviorIcon } from "../visualizations";
import { behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { core, guidance, adequate } from "@/lib/bylda-v2/coaching";
import { landscapeFingerprint, landscapeQuery } from "@/lib/bylda-v2/landscape";
import { canonicalExplorerQuery } from "@/lib/bylda-v2/canonical";
import { repsQuery } from "@/lib/queries";
import { QueryState } from "./QueryState";
import { HomeBehaviorInspector } from "./HomeBehaviorInspector";
import "./live-charts.css";
const measures = ["Rate", "Change", "Volume"] as const;

export function TeamLandscape({
  days: period,
  presentation = "directory",
}: {
  days?: number;
  presentation?: "directory" | "home";
}) {
  const { service, go, sourceFilter } = useWorkspace(),
    c = service.context!,
    reps = useQuery(repsQuery(c.organizationId));
  const [visible, setVisible] = useState(10);
  const [measure, setMeasure] = useState<(typeof measures)[number]>("Rate");
  const onHome = presentation === "home";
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
  // Share one count gutter so the same rate lands at the same x-coordinate in every row.
  const countWidth = samples.reduce(
    (width, sample) =>
      (sample.data ?? []).reduce(
        (max, { current }) =>
          current.rateAvailable && current.eligible
            ? Math.max(max, String(current.observed).length + String(current.eligible).length + 1)
            : max,
        width,
      ),
    5,
  );
  const team = useQuery(landscapeQuery(c.organizationId, null, days));
  const summary = useQuery(
    canonicalExplorerQuery(c.organizationId, { days, repId: sourceFilter?.repId }),
  );
  const eligible = (summary.data?.rows ?? []).filter((row) =>
    core.some((key) => key === row.behavior),
  );
  const teamFocus = eligible
    .filter((row) => adequate(row.current) && row.current.observed < row.current.eligible)
    .sort(
      (a, b) => a.current.observed / a.current.eligible - b.current.observed / b.current.eligible,
    )[0];
  const focusFor = (repId: string) => {
    const chances = eligible.flatMap((row) =>
      row.spread
        .filter((rep) => rep.rep_id === repId && rep.eligible >= 15 && rep.calls >= 3)
        .map((rep) => ({ ...rep, behavior: row.behavior })),
    );
    const focus = chances
      .filter((rep) => rep.observed < rep.eligible)
      .sort((a, b) => a.observed / a.eligible - b.observed / b.eligible)[0];
    return focus
      ? behaviorLabels[focus.behavior]
      : chances.length
        ? "Keep practicing"
        : "Gather more calls";
  };
  const selectedIndex = people.findIndex((person) => person.id === selected?.repId);
  return (
    <>
      {!onHome && (
        <div className="b2-people-brief">
          <div>
            <h2>
              {teamFocus
                ? behaviorLabels[teamFocus.behavior]
                : summary.isPending
                  ? "Checking calls…"
                  : "No focus yet"}
            </h2>
            {teamFocus && <p>{guidance[teamFocus.behavior as keyof typeof guidance].action}</p>}
          </div>
          <details>
            <summary>How focus is chosen</summary>
            <p>Lowest rate with at least 15 chances across 3 calls in the last {days} days.</p>
          </details>
        </div>
      )}
      <Section
        title="By rep"
        meta={measure === "Rate" || !onHome ? "Done / chances" : undefined}
        action={
          onHome ? (
            <div className="studio-measures" role="group" aria-label="Behavior measure">
              {measures.map((item) => (
                <button key={item} aria-pressed={measure === item} onClick={() => setMeasure(item)}>
                  {item}
                </button>
              ))}
            </div>
          ) : (
            <Go area="intelligence">All behaviors</Go>
          )
        }
      >
        <QueryState pending={reps.isPending} error={reps.error} retry={reps.refetch}>
          <div
            className={onHome ? "b2-table-scroll studio-matrix" : "b2-table-scroll b2-landscape"}
          >
            <table style={{ "--count-width": countWidth + "ch" } as CSSProperties}>
              <thead>
                <tr>
                  <th>Representative</th>
                  {!onHome && <th>Development focus</th>}
                  {core.map((key) => (
                    <th key={key} data-behavior={key}>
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
                    {!onHome && (
                      <td data-label="Development focus">
                        {summary.isPending
                          ? "Checking…"
                          : summary.error
                            ? "Unavailable"
                            : focusFor(p.id)}
                      </td>
                    )}
                    {core.map((key) => {
                      const row = samples[i]?.data?.find((item) => item.behavior === key);
                      const current = row?.current;
                      const teamSample = team.data?.find((item) => item.behavior === key)?.current;
                      const comparison =
                        teamSample?.rateAvailable && teamSample.eligible
                          ? teamSample.observed / teamSample.eligible
                          : undefined;
                      const rate = current?.eligible ? current.observed / current.eligible : null;
                      const delta =
                        row?.comparable && row.previous.eligible && rate !== null
                          ? Math.round((rate - row.previous.observed / row.previous.eligible) * 100)
                          : null;
                      return (
                        <td key={key} data-label={behaviorLabels[key]}>
                          <button
                            className="b2-cell-button"
                            data-tone={
                              onHome &&
                              rate !== null &&
                              current?.rateAvailable &&
                              current.eligible >= 15 &&
                              current.calls >= 3
                                ? rate >= 0.8
                                  ? "strong"
                                  : rate < 0.5
                                    ? "focus"
                                    : "neutral"
                                : undefined
                            }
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
                            {samples[i]?.isPending ? (
                              <span>Loading…</span>
                            ) : samples[i]?.error ? (
                              <span>Unavailable</span>
                            ) : onHome ? (
                              !current?.eligible ? (
                                "—"
                              ) : measure === "Volume" ? (
                                countsForMatrix(current)
                              ) : measure === "Change" ? (
                                delta === null ? (
                                  "—"
                                ) : (
                                  `${delta > 0 ? "+" : ""}${delta} pp`
                                )
                              ) : rate === null || !current.rateAvailable ? (
                                "—"
                              ) : (
                                <Position value={current} color={key} comparison={comparison} />
                              )
                            ) : (
                              <Position
                                value={landscapeFingerprint(samples[i]?.data)[key]}
                                color={key}
                                comparison={comparison}
                              />
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!people.length && <Notice>No reps yet.</Notice>}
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
          {people.length > 0 && (!onHome || measure === "Rate") && (
            <p className="b2-meta studio-matrix-key">
              <span>Rep</span>
              <span>Team</span>
            </p>
          )}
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
    </>
  );
}

function countsForMatrix(value: { observed: number; eligible: number }) {
  return `${value.observed}/${value.eligible}`;
}
