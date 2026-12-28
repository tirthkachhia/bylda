import { useQueries } from "@tanstack/react-query";
import { canonicalExplorerQuery } from "@/lib/bylda-v2/canonical";
import { core, counts } from "@/lib/bylda-v2/coaching";
import { rate } from "@/lib/bylda-v2/objectives";
import { behaviorLabels, type BehaviorKey } from "@/lib/bylda-v2/types";
import { QueryState } from "./QueryState";
import "./live-charts.css";

const week = 7 * 86_400_000;
const date = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function BehaviorTrend({
  org,
  repId,
  until,
  days,
  behavior,
  onBehavior,
}: {
  org: string;
  repId?: string | null;
  until: string;
  days: number;
  behavior: BehaviorKey;
  onBehavior: (value: BehaviorKey) => void;
}) {
  // Each response already contains two adjacent, independent source windows.
  const pairs = Math.min(4, Math.floor(days / 14));
  // Match the table’s exclusive cutoff. Rounding down to midnight lost today’s calls.
  const end = new Date(until).getTime();
  const queries = useQueries({
    queries: Array.from({ length: pairs }, (_, i) =>
      canonicalExplorerQuery(org, {
        repId,
        days: 7,
        until: new Date(end - (pairs - i - 1) * 2 * week).toISOString(),
      }),
    ),
  });
  const points = queries.flatMap((query, i) => {
    const row = query.data?.rows.find((entry) => entry.behavior === behavior);
    return [row?.previous, row?.current].map((sample, j) => ({
      start: end - (2 * (pairs - i) - j) * week,
      sample,
      value: sample?.rateAvailable ? rate(sample) : null,
    }));
  });
  return (
    <>
      <label className="b2-trend-control">
        Behavior{" "}
        <select
          value={behavior}
          onChange={(event) => onBehavior(event.target.value as BehaviorKey)}
        >
          {core.map((key) => (
            <option key={key} value={key}>
              {behaviorLabels[key]}
            </option>
          ))}
        </select>
      </label>
      <QueryState
        pending={queries.some((query) => query.isPending)}
        error={queries.find((query) => query.error)?.error}
        retry={() =>
          queries.forEach((query) => {
            if (query.isError) void query.refetch();
          })
        }
      >
        {points.some((point) => point.value !== null) ? (
          <figure className="b2-weekly-trend" data-behavior={behavior}>
            <div className="b2-weekly-trend-scroll">
              <div className="b2-weekly-trend-grid">
                <div className="b2-weekly-axis" aria-hidden="true">
                  <span>100%</span>
                  <span>50%</span>
                  <span>0%</span>
                </div>
                <ol aria-label={`Weekly measurements for ${behaviorLabels[behavior]}`}>
                  {points.map(({ start, sample, value }) => {
                    const weekEnding = date.format(start + week - 1);
                    return (
                      <li key={start}>
                        <div className="b2-weekly-dot-track" aria-hidden="true">
                          {value !== null && <i style={{ bottom: `${value * 100}%` }} />}
                        </div>
                        <small>{weekEnding}</small>
                        <strong>{value !== null && sample ? counts(sample) : "No data"}</strong>
                        {value !== null && (
                          <span className="sr-only">{Math.round(value * 100)}%</span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            </div>
            <figcaption className="b2-meta">
              Each dot shows the rate for seven days ending on the date shown (UTC). The latest week
              includes today’s calls.
            </figcaption>
          </figure>
        ) : (
          <p>No verified opportunities for this behavior in the displayed weeks.</p>
        )}
      </QueryState>
    </>
  );
}
