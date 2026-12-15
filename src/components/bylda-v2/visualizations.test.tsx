import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FingerprintGlyph } from "./visualizations";
import { behaviorKeys, type Fingerprint } from "@/lib/bylda-v2/types";
const values = Object.fromEntries(
  behaviorKeys.map((key) => [
    key,
    {
      observed: 5,
      eligible: 10,
      period: { start: "2026-12-01", end: "2026-12-05", label: "Fixture period" },
    },
  ]),
) as Fingerprint;
const render = (props: Parameters<typeof FingerprintGlyph>[0]) => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<FingerprintGlyph {...props} />);
  return host;
};
it("renders a five-axis polygon with exact counts and the real comparison sample", () => {
  const host = render({ values, comparison: values });
  expect(
    host.querySelector('[data-measured-shape="true"]')?.getAttribute("points")?.split(" "),
  ).toHaveLength(5);
  expect(host.querySelector('[data-comparison="true"]')).not.toBeNull();
  expect(host.querySelector("svg")?.getAttribute("aria-label")).toContain(
    "Clarifies before answering: 5/10",
  );
});
it("places measured zero at the origin while keeping an unavailable axis open", () => {
  const host = render({
    values: { ...values, discovery: { ...values.discovery!, observed: 0 }, listening: null },
  });
  const zero = host.querySelector('[data-axis="discovery"]')!;
  expect(zero.getAttribute("data-measured")).toBe("true");
  expect(zero.getAttribute("cx")).toBe("100");
  expect(zero.getAttribute("cy")).toBe("100");
  expect(host.querySelector('[data-axis="listening"]')?.getAttribute("data-measured")).toBe(
    "false",
  );
  expect(host.querySelector('[data-measured-shape="true"]')).toBeNull();
});
it("does not draw a closed comparison polygon across missing eligibility", () => {
  expect(
    render({ values, comparison: { ...values, premature: null } }).querySelector(
      '[data-comparison="true"]',
    ),
  ).toBeNull();
});
