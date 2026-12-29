import { ChevronDown } from "lucide-react";

export function CallOutcome({ outcome }: { outcome: string }) {
  if (outcome.length <= 68)
    return (
      <dl className="b2-call-outcome">
        <dt>Outcome</dt>
        <dd>{outcome}</dd>
      </dl>
    );
  const provenance = outcome.match(/ · (rep-reported|on call)$/)?.[0] ?? "";
  const description = outcome.slice(0, outcome.length - provenance.length);
  return (
    <details key={outcome} className="b2-call-outcome">
      <summary>
        <span>
          Outcome{provenance}
          <ChevronDown size={16} aria-hidden />
        </span>
        <span className="b2-outcome-preview" aria-hidden="true">
          {description}
        </span>
      </summary>
      <p>{description}</p>
    </details>
  );
}
