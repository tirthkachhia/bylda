import {
  behaviorKeys,
  behaviorLabels,
  type Fingerprint,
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
}: {
  values: Fingerprint;
  compact?: boolean;
}) {
  const center = 100,
    radius = 75,
    point = (index: number, r: number) => {
      const angle = ((index * 72 - 90) * Math.PI) / 180;
      return [center + Math.cos(angle) * r, center + Math.sin(angle) * r];
    };
  return (
    <div className={`b2-fingerprint ${compact ? "b2-compact" : ""}`}>
      <svg
        viewBox="0 0 200 200"
        role="img"
        aria-label="Behavioral fingerprint. Longer means more frequent, not better. Values are listed beside the figure."
      >
        {[0.25, 0.5, 0.75, 1].map((r) => (
          <circle
            key={r}
            cx={center}
            cy={center}
            r={radius * r}
            fill="none"
            stroke="var(--b2-line)"
          />
        ))}
        {behaviorKeys.map((key, i) => {
          const end = point(i, radius),
            r = rate(values[key]),
            p = point(i, radius * (r ?? 1));
          return (
            <g key={key} data-behavior={key}>
              <line x1={center} y1={center} x2={end[0]} y2={end[1]} stroke="var(--b2-line)" />
              {r !== null && (
                <line
                  x1={center}
                  y1={center}
                  x2={end[0]}
                  y2={end[1]}
                  stroke="var(--behavior-ink)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  opacity=".18"
                />
              )}
              {r !== null ? (
                <line
                  x1={center}
                  y1={center}
                  x2={p[0]}
                  y2={p[1]}
                  stroke="var(--behavior-ink)"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
              ) : null}
              <circle
                cx={p[0]}
                cy={p[1]}
                r="4"
                fill={r === null ? "var(--b2-shell)" : "var(--behavior-ink)"}
                stroke="var(--behavior-ink)"
              />
            </g>
          );
        })}
      </svg>
      <dl>
        {behaviorKeys.map((key) => (
          <div key={key} data-behavior={key}>
            <dt>{behaviorLabels[key]}</dt>
            <dd>
              <Position value={values[key]} color={key} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="b2-meta">Length = observed frequency. Open axes = not measured. Not a score.</p>
    </div>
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
