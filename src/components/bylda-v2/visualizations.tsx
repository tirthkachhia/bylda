import {
  behaviorKeys,
  behaviorLabels,
  type Fingerprint,
  type BehaviorKey,
  type Measurement,
  type EvidenceReference,
} from "@/lib/bylda-v2/types";
import { rate } from "@/lib/bylda-v2/objectives";
import { time } from "@/lib/bylda-v2/format";
export function Position({
  value,
  color = "clarification",
  comparison,
}: {
  value: Measurement | null;
  color?: string;
  comparison?: number;
}) {
  const r = rate(value);
  return (
    <span className="b2-position" data-behavior={color}>
      <span className="b2-count">
        {value && r !== null ? `${value.observed}/${value.eligible}` : "Not measured"}
      </span>
      {r !== null && (
        <span className="b2-track" aria-hidden="true">
          {comparison !== undefined && <i style={{ left: `${comparison * 100}%` }} />}
          <b style={{ left: `${r * 100}%` }} />
        </span>
      )}
    </span>
  );
}
export function FingerprintView({
  values,
  compact = false,
  comparison,
  variant = "profile",
}: {
  values: Fingerprint;
  compact?: boolean;
  comparison?: Fingerprint;
  variant?: "profile" | "polygon";
}) {
  return (
    <div className={`b2-fingerprint ${compact ? "b2-compact" : ""}`}>
      {variant === "polygon" ? (
        <FingerprintGlyph values={values} comparison={comparison} />
      ) : (
        <ProfileGlyph values={values} comparison={comparison} />
      )}
      <dl>
        {behaviorKeys.map((key) => (
          <div key={key} data-behavior={key}>
            <dt>{behaviorLabels[key]}</dt>
            <dd>
              <Position
                value={values[key]}
                color={key}
                comparison={comparison ? (rate(comparison[key]) ?? undefined) : undefined}
              />
            </dd>
          </div>
        ))}
      </dl>
      <p className="b2-meta">
        Length = observed frequency. Open axes = not measured.{" "}
        {comparison ? "Dashed = comparison sample. " : ""}Not a score.
      </p>
    </div>
  );
}
function ProfileGlyph({ values, comparison }: { values: Fingerprint; comparison?: Fingerprint }) {
  const point = (i: number, r: number) => {
    const angle = ((i * 72 - 90) * Math.PI) / 180;
    return [100 + Math.cos(angle) * 75 * r, 100 + Math.sin(angle) * 75 * r];
  };
  return (
    <svg
      viewBox="0 0 200 200"
      role="img"
      aria-label="Behavioral profile. Colored segment length is observed frequency, not quality. Exact counts are listed beside the figure."
    >
      {[0.25, 0.5, 0.75, 1].map((r) => (
        <circle key={r} cx="100" cy="100" r={75 * r} fill="none" stroke="var(--b2-line)" />
      ))}
      {behaviorKeys.map((key, i) => {
        const end = point(i, 1),
          value = rate(values[key]),
          p = point(i, value ?? 1),
          comparisonRate = comparison ? rate(comparison[key]) : null,
          b = comparisonRate !== null ? point(i, comparisonRate) : null;
        return (
          <g key={key} data-behavior={key}>
            <line x1="100" y1="100" x2={end[0]} y2={end[1]} stroke="var(--b2-line)" />
            {value !== null && (
              <line
                x1="100"
                y1="100"
                x2={p[0]}
                y2={p[1]}
                stroke="var(--behavior-ink)"
                strokeWidth="8"
              />
            )}
            <circle
              cx={p[0]}
              cy={p[1]}
              r="3"
              fill={value === null ? "var(--b2-shell)" : "var(--behavior-ink)"}
              stroke="var(--behavior-ink)"
            />
            {b && <circle cx={b[0]} cy={b[1]} r="2" fill="var(--b2-text)" />}
          </g>
        );
      })}
    </svg>
  );
}
export function FingerprintGlyph({
  values,
  comparison,
  axes = behaviorKeys,
}: {
  values: Fingerprint;
  comparison?: Fingerprint;
  axes?: readonly BehaviorKey[];
}) {
  const point = (i: number, ratio: number) => {
    const angle = ((i * (360 / axes.length) - 90) * Math.PI) / 180;
    return [100 + Math.cos(angle) * 78 * ratio, 100 + Math.sin(angle) * 78 * ratio];
  };
  const shape = (values: Fingerprint) =>
    axes.map((key, i) => ({
      key,
      ratio: rate(values[key]),
      point: point(i, rate(values[key]) ?? 1),
    }));
  const measured = shape(values),
    baseline = comparison ? shape(comparison) : [];
  const path = (points: typeof measured) => points.map((v) => v.point.join(",")).join(" ");
  const label = axes
    .map(
      (key) =>
        `${behaviorLabels[key]}: ${values[key] && rate(values[key]) !== null ? `${values[key]!.observed}/${values[key]!.eligible}` : "not measured"}`,
    )
    .join("; ");
  return (
    <svg
      className="b2-fingerprint-glyph"
      viewBox="0 0 200 200"
      role="img"
      aria-label={`Behavioral fingerprint. ${label}. Frequency, not a score.`}
    >
      <title>{label}</title>
      {[0.25, 0.5, 0.75, 1].map((r) => (
        <polygon
          key={r}
          points={axes.map((_, i) => point(i, r).join(",")).join(" ")}
          fill="none"
          stroke="var(--b2-line)"
          strokeWidth="1.2"
        />
      ))}
      {axes.map((key, i) => (
        <line
          key={key}
          x1="100"
          y1="100"
          x2={point(i, 1)[0]}
          y2={point(i, 1)[1]}
          stroke="var(--b2-line)"
          strokeDasharray="3 4"
        />
      ))}
      {baseline.length > 0 && baseline.every((v) => v.ratio !== null) && (
        <polygon
          data-comparison="true"
          points={path(baseline)}
          fill="none"
          stroke="#6d6680"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
      )}
      {measured.every((v) => v.ratio !== null) ? (
        <polygon
          data-measured-shape="true"
          points={path(measured)}
          fill="#8555a8"
          fillOpacity=".22"
          stroke="#7e509d"
          strokeWidth="2"
        />
      ) : (
        measured.map((v, i) => {
          const next = measured[(i + 1) % measured.length];
          return v.ratio !== null && next.ratio !== null ? (
            <line
              key={v.key}
              x1={v.point[0]}
              y1={v.point[1]}
              x2={next.point[0]}
              y2={next.point[1]}
              stroke="#7e509d"
              strokeWidth="2"
            />
          ) : null;
        })
      )}
      {measured.map((v) => (
        <circle
          key={v.key}
          data-axis={v.key}
          data-measured={v.ratio !== null}
          cx={v.point[0]}
          cy={v.point[1]}
          r={v.ratio === null ? 3.5 : 2}
          fill={v.ratio === null ? "var(--b2-shell)" : "#7e509d"}
          stroke="#7e509d"
        />
      ))}
    </svg>
  );
}
export function BehaviorIcon({ behavior }: { behavior: string }) {
  if (["discovery", "clarification", "listening", "next-step"].includes(behavior))
    return (
      <span className="b2-behavior-icon" aria-hidden="true">
        <img src={"/figma/behavior-" + behavior + ".svg"} alt="" />
      </span>
    );
  const paths: Record<string, string> = {
    discovery: "M3 5l7 5 7-5M3 10l7 5 7-5M6 15l4 3 4-3",
    clarification: "M2 4l7 6-7 6M9 10h8m-4-4l4 4-4 4",
    listening: "M3 15V8m4 7V4m4 11V6m4 9v-4M1 18h17",
    premature: "M2 10h15M10 4l7 6-7 6",
    "next-step": "M2 17h4v-5h5V7h6V2",
  };
  return (
    <svg
      className="b2-behavior-icon"
      data-behavior={behavior}
      viewBox="0 0 20 20"
      fill="none"
      stroke="var(--behavior-ink)"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[behavior] ?? paths.clarification} />
    </svg>
  );
}
export function ObservationStrip({
  value,
  behavior,
}: {
  value: Measurement | null;
  behavior?: string;
}) {
  if (!value || rate(value) === null) return <span>Not measured</span>;
  return (
    <span
      data-behavior={behavior}
      className="b2-observation"
      aria-label={`${value.observed} observed in ${value.eligible} eligible situations`}
    >
      {Array.from({ length: Math.min(value.eligible, 40) }, (_, i) => (
        <i key={i} data-observed={i < value.observed} aria-hidden="true" />
      ))}
      <span className="b2-meta">
        {value.observed}/{value.eligible}
      </span>
    </span>
  );
}
export function EvidenceTimeline({
  evidence,
  onSelect,
  selected,
}: {
  evidence: EvidenceReference[];
  onSelect?: (seconds: number) => void;
  selected?: number;
}) {
  if (!evidence.length) return <p className="b2-meta">No timed evidence available.</p>;
  const start = Math.floor(Math.min(...evidence.map((e) => e.start)) / 60) * 60,
    end = Math.max(...evidence.map((e) => e.end)),
    span = Math.max(50, end - start);
  return (
    <div className="b2-timeline">
      <div className="b2-lane">
        <span>Rep</span>
        <hr />
      </div>
      <div className="b2-lane">
        <span>Buyer</span>
        <hr />
      </div>
      {evidence.map((e) => (
        <button
          className={`b2-event b2-event-${e.speaker}`}
          key={e.id}
          style={{ left: `${12 + ((e.start - start) / span) * 82}%` }}
          aria-label={`${time(e.start)} ${e.speaker}: ${e.summary}`}
          aria-pressed={selected === e.start}
          title={e.summary}
          onClick={() => onSelect?.(e.start)}
        />
      ))}
      <p className="b2-meta b2-timeline-scale">
        <span>{time(start)}</span>
        <span>Event order · not causation</span>
        <span>{time(start + span)}</span>
      </p>
    </div>
  );
}
