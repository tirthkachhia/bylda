import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  libraryEntries,
  libraryRevision,
  librarySources,
} from "../../../../supabase/functions/_shared/coaching/sales-library-data";
import { PracticeReferences } from "./PracticeReferences";
it("shows only local sources for the precise exercise and hides stale or altered citations", () => {
  const row = libraryEntries.find(
    (e) => e.audience === "rep" && e.promptHint && e.methodIds.length,
  )!;
  const library = { revision: libraryRevision, entryId: row.id, sourceIds: [...row.sourceIds] };
  const valid = { id: row.methodIds[0], tailored: true, library };
  const show = (method: typeof valid) =>
    renderToStaticMarkup(<PracticeReferences method={method} />);
  const host = document.createElement("div");
  host.innerHTML = show(valid);
  expect(host.querySelectorAll("a")).toHaveLength(library.sourceIds.length);
  const urls = new Set(
    librarySources.filter((s) => library.sourceIds.includes(s.id)).map((s) => new URL(s.url).href),
  );
  for (const a of host.querySelectorAll("a")) expect(urls.has(a.href)).toBe(true);
  expect(show(valid)).toContain("Guidance supplied for this rewrite");
  expect(show({ ...valid, tailored: false })).toContain("Related reading");
  expect(show({ ...valid, tailored: false })).not.toContain("rewrite");
  expect(show({ ...valid, id: "defer" })).toBe("");
  expect(show({ ...valid, id: "unknown" })).toBe("");
  expect(show({ ...valid, library: { ...library, revision: "stale" } })).toBe("");
  expect(show({ ...valid, library: { ...library, sourceIds: ["https://example.org"] } })).toBe("");
});
