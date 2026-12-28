import {
  libraryEntries,
  librarySources,
} from "../../../../supabase/functions/_shared/coaching/sales-library-data";
import type { LibraryLesson } from "../../../../supabase/functions/_shared/coaching/library-guidance";

import {
  methods,
  stageNames,
  type CoachingStage,
  type SalesMethod,
} from "../../../../supabase/functions/_shared/coaching/sales-methods";

export type CatalogEntry = {
  id: string;
  title: string;
  author: string;
  kind: string;
  url: string;
  detail: string;
  topics: string[];
  lessons: LibraryLesson[];
  related: SalesMethod[];
};
const normalize = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
function terms(row: CatalogEntry) {
  return normalize(
    [
      row.title,
      row.author,
      row.kind,
      row.detail,
      ...row.topics,
      ...row.lessons.flatMap((l) => [
        l.title,
        l.useWhen,
        l.objective,
        l.audience,
        ...(l.searchTerms ?? []),
      ]),
      ...row.related.flatMap((m) => [stageNames[m.stage], m.title, m.skill, m.move]),
    ].join(" "),
  );
}
export function catalogMatches(
  rows: CatalogEntry[],
  keyword: string,
  stage: CoachingStage | "",
  kind: string,
) {
  const query = normalize(keyword).split(/ +/).filter(Boolean);
  return rows.filter((row) => {
    if (kind && kind !== row.kind) return false;
    if (stage && !row.related.some((m) => m.stage === stage)) return false;
    const searchable = terms(row);
    return query.every((word) => searchable.includes(word));
  });
}
export const entries: CatalogEntry[] = librarySources.map((source) => {
  const lessons = libraryEntries.filter((l: LibraryLesson) => l.sourceIds.includes(source.id));
  return {
    id: source.id,
    title: source.title,
    author: source.creator,
    kind: source.type,
    url: source.url,
    detail: source.description,
    topics: [...new Set(lessons.map((l) => l.topic))],
    lessons,
    related: exercises(lessons.flatMap((l) => l.methodIds)),
  };
});
function exercises(ids: readonly string[]) {
  return methods.filter((m) => ids.includes(m.id));
}
