import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StoredPublication } from "./StoredPublication";
import type { RepReportRow } from "@/lib/coaching/types";

const row = {
  id: "publication",
  rep_id: "rep",
  period_start: "2026-11-01",
  period_end: "2026-11-08",
  window_start: "2026-11-01T00:00:00.000Z",
  window_end: "2026-11-08T00:00:00.000Z",
  time_zone: "America/New_York",
  call_count: 3,
  publication_version: 2,
  created_at: "2026-11-09",
  report: {
    headline: "Retained report headline",
    patterns: [
      {
        title: "One saved pattern",
        what_happened: "Stored explanation",
        say_instead: "Saved practice line",
        cited: [
          {
            call_id: "source-call",
            exchange_index: -1,
            rep_text: "Exact retained words",
            customer_text: "Buyer words",
            start_s: null,
            at: "Unknown",
            behavior_source: { run_id: "original-run", turn_id: 8, event_id: "original-event" },
          },
        ],
      },
    ],
    strength: null,
    drill: { focus: "Saved focus", line_to_practice: "Saved drill" },
  },
} as RepReportRow;
const render = (value: RepReportRow, format = "reader") =>
  renderToStaticMarkup(createElement(StoredPublication, { row: value, org: "org", format }));

describe("stored publication presentations", () => {
  it("renders the same stored narrative and source identity in reader, email and print", () => {
    const outputs = ["reader", "email", "print"].map((format) => render(row, format));
    for (const html of outputs) {
      for (const value of [
        "Retained report headline",
        "Stored explanation",
        "Saved practice line",
        "Exact retained words",
        "Saved drill",
        "original-run",
        "turnId=8",
        "source-call",
        "Coaching report",
        "America/New_York",
      ])
        expect(html).toContain(value);
      expect(html).not.toContain("at=0");
    }
    expect(
      new Set(
        outputs.map((html) =>
          html.replace(/b2-publication-(reader|email|print)/g, "b2-publication-format"),
        ),
      ).size,
    ).toBe(1);
  });
  it("shows unavailable instead of crashing or substituting malformed source content", () => {
    const broken = structuredClone(row);
    broken.report!.patterns[0].cited = [null as never];
    expect(render(broken)).toContain("stored publication format is unavailable");
    expect(render({ ...row, report: null })).toContain("stored publication format is unavailable");
  });
});
