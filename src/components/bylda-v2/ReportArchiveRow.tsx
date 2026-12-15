import type { ReactNode } from "react";
function periodDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value))) return value;
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}
/** The publication archive row from PR #11, shared by demo and live archives. */
export function ReportArchiveRow({
  title,
  start,
  end,
  audience,
  calls,
  headline,
  children,
  badge = "REPORT",
}: {
  title: string;
  start: string;
  end: string;
  audience: string;
  calls: number | null;
  headline: string;
  children: ReactNode;
  badge?: string;
}) {
  return (
    <article className="b2-archive-row">
      <div className="b2-document-thumbnail" aria-hidden="true">
        <strong>Bylda</strong>
        <span>{badge}</span>
        <i />
        <i />
        <i />
        <i />
      </div>
      <div>
        <p className="b2-meta">
          {periodDate(start)} – {periodDate(end)}
        </p>
        <h2>{title}</h2>
        <p className="b2-meta">
          {audience}
          {calls !== null ? ` · ${calls} ${calls === 1 ? "call" : "calls"}` : ""}
        </p>
      </div>
      <div className="b2-archive-finding">
        <p className="b2-meta">HEADLINE FINDING</p>
        <h3 className="b2-editorial">{headline}</h3>
      </div>
      <div>{children}</div>
    </article>
  );
}
