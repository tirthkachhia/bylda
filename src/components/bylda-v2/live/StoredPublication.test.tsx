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
  it("shows the source dates separately only when the local days differ", () => {
    const same = render({ ...row, time_zone: "UTC" });
    expect(same).toContain("UTC");
    expect(same).not.toContain("Source window:");
    expect(render(row)).toContain("Source window:");
    expect(render({ ...row, window_start: null })).not.toContain("Source window:");
  });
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

it("groups shared evidence, coaching notes and next steps without modifying the original", () => {
  const saved = structuredClone(row);
  const r = saved.report!;
  r.patterns[0].title = "Flat reply while buyer was still engaged";
  r.patterns.push({ ...r.patterns[0], title: "No firm next step" });
  r.drill.focus = "Agree on a next step";
  const before = structuredClone(saved);
  const html = render(saved);
  expect(html.match(/Exact retained words/g)).toHaveLength(1);
  expect(html.match(/Open exchange/g)).toHaveLength(2);
  expect(html).toContain("Pick one detail");
  expect(html).toContain("next 5 proposed follow-ups");
  expect(html).not.toContain("Skills across calls");
  expect(saved).toEqual(before);
});
it("shows rates only for adequate samples and keeps the dialogue in turn order", () => {
  const saved = structuredClone(row);
  const r = saved.report!;
  r.measures = [
    { key: "discovery", label: "Discovery", eligible: 15, observed: 9, calls: 3, adequate: true },
    {
      key: "clarification",
      label: "Clarification",
      eligible: 2,
      observed: 1,
      calls: 1,
      adequate: false,
    },
    { key: "listening", label: "Listening", eligible: 0, observed: 0, calls: 0, adequate: false },
  ];
  r.patterns[0].cited[0].buyer_first = true;
  r.patterns[0].cited[0].situation = "A question about <price>";
  r.patterns[0].why_it_matters = "The concern may remain open.";
  r.drill.check = "Count the next five.";
  r.drill.review_question = "What was the concern?";
  for (const format of ["reader", "email", "print"]) {
    const html = render(saved, format);
    expect(html).toContain("60%");
    expect(html).not.toContain("50%");
    expect(html).toContain("No chances");
    expect(html).toContain("A question about &lt;price&gt;");
    expect(html.indexOf("Buyer words")).toBeLessThan(html.indexOf("Exact retained words"));
    expect(html).toContain("The concern may remain open.");
    expect(html).toContain("Count the next five.");
    expect(html).toContain("What was the concern?");
  }
});

it("opens retained call evidence and rejects cross-call details", () => {
  const saved = structuredClone(row);
  const example = {
    ...saved.report!.patterns[0].cited[0],
    buyer_first: true,
    buyer_reply: "That makes sense.",
    reason: "Clarified the request.",
    canonical_source: { run_id: "saved-run", event_id: "saved-event", turn_id: 4 },
  };
  saved.report!.call_reviews = [
    {
      call_id: example.call_id,
      skills: [
        {
          label: "Clarification",
          example,
          observed: 1,
          eligible: 1,
          example_observed: true,
          practice: "Which part concerns you?",
        },
      ],
    },
  ];
  for (const format of ["reader", "email", "print"]) {
    const html = render(saved, format);
    expect(html).toContain("Call by call");
    expect(html).toContain("canonical%3Asaved-run%3A4");
    expect(html).toContain("That makes sense.");
    expect(html).toContain("Clarified the request.");
    expect(html).toContain("Which part concerns you?");
  }
  saved.report!.call_reviews[0].call_id = "unrelated";
  expect(render(saved)).toContain("stored publication format is unavailable");
});
