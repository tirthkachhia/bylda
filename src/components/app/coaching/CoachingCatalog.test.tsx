import { catalogMatches, entries } from "./catalog-search";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { CoachingCatalog } from "./CoachingCatalog";
import {
  librarySources,
  libraryEntries,
} from "../../../../supabase/functions/_shared/coaching/sales-library-data";
it("indexes every audited source and every lesson, including manager topics", () => {
  expect(entries).toHaveLength(librarySources.length);
  expect(new Set(entries.flatMap((row) => row.lessons.map((l) => l.id)))).toEqual(
    new Set(libraryEntries.map((l) => l.id)),
  );
  for (const row of entries) {
    expect(catalogMatches(entries, row.title, "", row.kind)).toContain(row);
    expect(catalogMatches(entries, row.author.toUpperCase(), "", "")).toContain(row);
    expect(catalogMatches(entries, row.author, "", "unavailable")).toHaveLength(0);
    for (const method of row.related)
      expect(catalogMatches(entries, method.title, method.stage, "")).toContain(row);
  }
});
it("shows searchable original guidance, a safe source link, and the related exercise", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"),
    choose = vi.fn();
  document.body.append(host);
  const root = createRoot(host);
  try {
    act(() => root.render(<CoachingCatalog choose={choose} />));
    const target = entries.find((e) => e.related.length && e.lessons.length)!;
    const input = host.querySelector("input")!;
    const type = (s: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, s);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    type("zzzz unavailable test source");
    expect(host.querySelectorAll("article")).toHaveLength(0);
    type(target.title);
    const row = [...host.querySelectorAll("article")].find((article) =>
      article.querySelector("h4")?.textContent?.includes(target.title),
    )!;
    const link = row.querySelector("a")!;
    expect(link.href).toEqual(new URL(target.url).href);
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(row.textContent).toContain(target.lessons[0].guardrail);
    act(() => row.querySelector<HTMLButtonElement>(".sales-catalog-picks button")!.click());
    expect(choose).toHaveBeenCalledWith(target.related[0]);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it.each([
  ["Branding Playbook", "acq-brand-proof"],
  ["Closing Playbook", "acq-close-review"],
  ["Hooks Playbook", "acq-creative-hook"],
  ["Ads Playbook", "acq-creative-audit"],
  ["Marketing Machine", "acq-recurring-marketing"],
  ["Lead Nurture Playbook", "acq-nurture"],
  ["Proof Playbook", "acq-approve-proof"],
  ["Pricing Playbook", "acq-price-value"],
  ["Price Raise Playbook", "acq-price-change"],
  ["Fast Cash Playbook", "acq-promo-cash"],
  ["Lifetime Value Playbook", "acq-customer-economics"],
  ["Retention Playbook", "acq-retention-signal"],
])("finds the public teaching related to %s", (name, lesson) => {
  const matches = catalogMatches(entries, name, "", "");
  expect(matches.flatMap((m) => m.lessons.map((l) => l.id))).toContain(lesson);
});
