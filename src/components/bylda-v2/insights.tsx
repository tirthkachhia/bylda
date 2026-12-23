export function Initials({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  return (
    <span aria-hidden className="ph-initials" data-tone={(name.charCodeAt(0) || 0) % 4}>
      {initials || "?"}
    </span>
  );
}
type Sample = { observed: number; eligible: number };
export function Rate({ value }: { value: Sample }) {
  if (!value.eligible) return <span className="b2-meta">No opportunities</span>;
  const percent = Math.round((value.observed / value.eligible) * 100);
  return (
    <span className="ph-rate" data-tone={percent < 35 ? "low" : percent < 70 ? "mid" : "high"}>
      <strong>{percent}%</strong>
      <span aria-hidden="true">
        <i style={{ width: percent + "%" }} />
      </span>
    </span>
  );
}
