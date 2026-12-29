import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { installByldaPickers } from "./bylda-picker";

let dispose: ReturnType<typeof installByldaPickers>;
const previous = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "showPopover");
const menu = () => document.querySelector<HTMLElement>('[role="listbox"]');
const key = (key: string) =>
  document.activeElement?.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
const field = () => document.querySelector("select")!;
const active = () =>
  document.getElementById(menu()!.getAttribute("aria-activedescendant")!)?.textContent;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Object.defineProperty(HTMLElement.prototype, "showPopover", {
    value: vi.fn(),
    configurable: true,
  });
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  dispose = installByldaPickers();
  document.body.innerHTML =
    '<form><label>Industry<select name="industry" required><option value="" disabled selected>Select</option><option>Consulting</option><optgroup label="Other" disabled><option>Agency</option></optgroup><option>Software</option><option hidden>Test</option><option>Services</option></select></label></form>';
});
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  if (previous) Object.defineProperty(HTMLElement.prototype, "showPopover", previous);
  else Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("navigates only enabled options and keeps native validation and form data", () => {
  const input = field();
  input.focus();
  key("ArrowDown");
  expect(menu()?.getAttribute("aria-label")).toBe("Industry");
  expect(menu()?.textContent).not.toContain("Test");
  expect(active()).toBe("Consulting");
  key("ArrowDown");
  expect(active()).toBe("Software");
  expect(input.validity.valueMissing).toBe(true);
  key("Enter");
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(input);
  expect(new FormData(input.form!).get("industry")).toBe("Software");
});
it("preserves focus in dialogs and dismisses without committing on Escape, Tab and outside presses", () => {
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.append(field());
  document.body.append(dialog);
  const closeDialog = vi.fn();
  dialog.addEventListener("keydown", closeDialog);
  field().click();
  expect(dialog.contains(menu())).toBe(true);
  key("End");
  expect(active()).toBe("Services");
  key("Escape");
  expect(closeDialog).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(field());
  field().click();
  key("Tab");
  expect(menu()).toBeNull();
  field().click();
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(menu()).toBeNull();
  expect(field().value).toBe("");
});
it("supports typeahead, notifies exactly once and ignores reselecting the same value", () => {
  const onChange = vi.fn();
  field().addEventListener("change", onChange);
  field().focus();
  key("s");
  key("e");
  expect(active()).toBe("Services");
  key("Enter");
  field().click();
  menu()!.querySelector<HTMLElement>('[aria-selected="true"]')!.click();
  expect(onChange).toHaveBeenCalledTimes(1);
});
it("does not commit stale choices after an async refresh", async () => {
  field().click();
  const choice = menu()!.querySelector<HTMLElement>("[role=option]:not([aria-disabled])")!;
  field().options[1].remove();
  choice.click();
  await Promise.resolve();
  expect(menu()).toBeNull();
  expect(field().value).toBe("");
});
it("leaves multi-selects, disabled fields, and native list boxes alone", () => {
  for (const attr of ["multiple", "disabled", "size", "data-native-picker"]) {
    field().setAttribute(attr, "3");
    field().click();
    expect(menu()).toBeNull();
    field().removeAttribute(attr);
  }
});
it("routes pointer choices to a dynamically mounted controlled React field", () => {
  const changed = vi.fn();
  function Example() {
    const [value, set] = useState("A");
    return (
      <>
        <select
          aria-label="Workspace"
          value={value}
          onChange={(e) => {
            changed();
            set(e.currentTarget.value);
          }}
        >
          <option>A</option>
          <option>B</option>
        </select>
        <output>{value}</output>
      </>
    );
  }
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  const root = createRoot(host);
  act(() => root.render(<Example />));
  field().click();
  act(() => menu()!.querySelectorAll<HTMLElement>("[role=option]")[1].click());
  expect(changed).toHaveBeenCalledOnce();
  expect(host.querySelector("output")?.textContent).toBe("B");
  act(() => root.unmount());
});
