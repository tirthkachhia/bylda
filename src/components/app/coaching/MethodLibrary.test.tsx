import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { MethodLibrary } from "./MethodLibrary";
import { emptySalesContext } from "../../../../supabase/functions/_shared/coaching/sales-context";
function Editor() {
  const [value, change] = useState({
    ...emptySalesContext,
    playbook: "Discovery: Preserve this line.",
  });
  return (
    <>
      <MethodLibrary value={value} change={change} />
      <output>{value.playbook}</output>
    </>
  );
}
it("appends a draft once, previews its cue and withdraws it for refusals without a network call", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    act(() => root.render(<Editor />));
    const stage = host.querySelector("select")!;
    act(() => {
      stage.value = "objections";
      stage.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const append = host.querySelector("button")!;
    act(() => append.click());
    expect(append.disabled).toBe(true);
    expect(host.querySelector("output")?.textContent).toMatch(
      /^Discovery: Preserve this line.\nObjections: Acknowledge the cost/,
    );
    const field = host.querySelector("input")!;
    const test = (text: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          field,
          text,
        );
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
    test("That is over budget.");
    expect(host.querySelector("[aria-live]")?.textContent).toContain("Your draft");
    test("Please put me on your do-not-call list");
    expect(host.querySelector("[aria-live]")?.textContent).toContain("No exercise");
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
