import {
  libraryEntries,
  libraryRevision,
  librarySources,
} from "../../../../supabase/functions/_shared/coaching/sales-library-data";
import type { Practice } from "../../../../supabase/functions/_shared/coaching/next-call-practice";

export function PracticeReferences({ method }: { method: NonNullable<Practice["method"]> }) {
  const receipt = method.library;
  if (
    typeof method.tailored !== "boolean" ||
    !receipt ||
    receipt.revision !== libraryRevision ||
    !Array.isArray(receipt.sourceIds)
  )
    return null;
  const match = libraryEntries.find(
    (e) => e.id === receipt.entryId && e.audience === "rep" && e.methodIds.includes(method.id),
  );
  if (
    !match ||
    ["permission", "defer", "incumbent"].includes(method.id) ||
    receipt.sourceIds.length !== match.sourceIds.length ||
    !match.sourceIds.every((id) => receipt.sourceIds.includes(id))
  )
    return null;
  // Only use links from the local catalog, never URLs supplied in a saved result.
  const sources = librarySources.filter(
    (row) => match.sourceIds.includes(row.id) && /^https:\/\//.test(row.url),
  );
  if (!sources.length) return null;
  return (
    <div className="b2-practice-references">
      <p>
        <strong>
          {method.tailored ? "Guidance supplied for this rewrite" : "Related reading"}
        </strong>{" "}
        · {match.title}
      </p>
      <p>{match.check}</p>
      <p>{match.guardrail}</p>
      <ul>
        {sources.map((source) => (
          <li key={source.id}>
            <a
              href={source.url}
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              target="_blank"
            >
              {source.title} <span aria-hidden="true">↗</span>
            </a>{" "}
            · {source.creator}
          </li>
        ))}
      </ul>
      <small>Bylda exercise · {libraryRevision}</small>
    </div>
  );
}
