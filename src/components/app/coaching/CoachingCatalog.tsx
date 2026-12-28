import { libraryRevision } from "../../../../supabase/functions/_shared/coaching/sales-library-data";
import { catalogMatches, entries, type CatalogEntry } from "./catalog-search";
import { useDeferredValue, useId, useState } from "react";
import {
  stageNames,
  type CoachingStage,
  type SalesMethod,
} from "../../../../supabase/functions/_shared/coaching/sales-methods";
export function ReferenceLink({ entry }: { entry: CatalogEntry }) {
  try {
    const link = new URL(entry.url);
    if (link.protocol !== "https:" || link.username || link.password) return null;
    return (
      <a href={link.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        {entry.title} <span aria-hidden="true">↗</span>
      </a>
    );
  } catch {
    return null;
  }
}
export function CoachingCatalog({ choose }: { choose: (method: SalesMethod) => void }) {
  const id = useId();
  const [input, setInput] = useState("");
  const search = useDeferredValue(input);
  const [stage, setStage] = useState<CoachingStage | "">("");
  const [kind, setKind] = useState("");
  const [limit, setLimit] = useState(5);
  const result = catalogMatches(entries, search, stage, kind);
  const kinds = [...new Set(entries.map((e) => e.kind))].sort();
  const reset = () => {
    setInput("");
    setStage("");
    setKind("");
    setLimit(5);
  };
  const dirty = !!(input || kind || stage);
  return (
    <details className="sales-catalog">
      <summary>
        Explore lessons and sources <span>{entries.length} sources</span>
      </summary>
      <p>
        Bylda wrote these lessons. Manager lessons guide team decisions. Only rep lessons can inform
        a practice script. Open a source in a new tab for further reading.
      </p>
      <label htmlFor={id}>Search by title, author or situation</label>
      <input
        type="search"
        id={id}
        value={input}
        placeholder="Try budget, discovery or a book title"
        autoComplete="off"
        onChange={(e) => {
          setInput(e.target.value);
          setLimit(5);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
      />
      <div className="sales-pair">
        <label>
          Filter by stage
          <select
            value={stage}
            onChange={(e) => {
              setStage(e.target.value as CoachingStage | "");
              setLimit(5);
            }}
          >
            <option value="">All stages</option>
            {Object.entries(stageNames).map(([key, v]) => (
              <option key={key} value={key}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Source type
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setLimit(5);
            }}
          >
            <option value="">All types</option>
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="sales-catalog-count">
        <span role="status">
          {result.length === 0
            ? "No matching sources"
            : result.length === 1
              ? "1 matching source"
              : result.length + " matching sources"}
        </span>
        {dirty && (
          <button type="button" onClick={reset}>
            Clear filters
          </button>
        )}
      </div>
      {result.slice(0, limit).map((row) => (
        <article key={row.id}>
          <span>
            {row.kind} · {row.author}
          </span>
          <h4>
            <ReferenceLink entry={row} />
          </h4>
          <p>{row.detail}</p>
          {row.lessons
            .filter(
              (l) =>
                !stage || row.related.some((m) => m.stage === stage && l.methodIds.includes(m.id)),
            )
            .map((lesson) => (
              <details className="sales-lesson" key={lesson.id}>
                <summary>
                  {lesson.title} <span>{lesson.audience === "manager" ? "Manager" : "Rep"}</span>
                </summary>
                <p>{lesson.objective}</p>
                <dl>
                  <dt>When to use it</dt>
                  <dd>{lesson.useWhen}</dd>
                  <dt>Try this</dt>
                  <dd>{lesson.drill}</dd>
                  <dt>Check your work</dt>
                  <dd>{lesson.check}</dd>
                  <dt>Boundary</dt>
                  <dd>{lesson.guardrail}</dd>
                </dl>
                {lesson.sourceIds.length > 1 && (
                  <p>
                    Related reading ·{" "}
                    {entries
                      .filter((e) => e.id !== row.id && lesson.sourceIds.includes(e.id))
                      .map((e) => (
                        <span key={e.id}>
                          {" "}
                          <ReferenceLink entry={e} />{" "}
                        </span>
                      ))}
                  </p>
                )}
              </details>
            ))}
          <div className="sales-catalog-picks">
            {row.related
              .filter((m) => !stage || m.stage === stage)
              .map((m) => (
                <button type="button" key={m.id} onClick={() => choose(m)}>
                  Try {m.title.toLowerCase()}
                </button>
              ))}
          </div>
        </article>
      ))}
      {result.length > limit && (
        <button type="button" onClick={() => setLimit((l) => l + 5)}>
          Show {Math.min(result.length - limit, 5)} more
        </button>
      )}
      <small>Library version {libraryRevision}</small>
    </details>
  );
}
