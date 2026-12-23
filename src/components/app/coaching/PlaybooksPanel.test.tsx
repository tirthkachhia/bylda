import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { PlaybooksPanel } from "./PlaybooksPanel";
const controls = vi.hoisted(() => ({
  save: vi.fn(),
  archive: vi.fn(),
  extract: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { id: "manager" }, currentOrgId: "org" }),
}));
vi.mock("@tanstack/react-router", () => ({ useBlocker: vi.fn() }));
vi.mock("@/lib/queries", () => ({
  playbooksQuery: () => ({
    data: ["owner", "manager"].map((created_by) => ({
      id: created_by,
      created_by,
      name: created_by + " guide",
      status: "active",
      updated_at: "2026-01-01",
      current_version_id: "current",
      current: { id: "current", version: 2, content: "Saved process" },
    })),
  }),
  playbookVersionsQuery: () => ({
    data: [{ id: "old", content: "First process", version: 1, created_at: "2025-01-01" }],
  }),
  playbookGuidelinesQuery: () => ({ data: [] }),
  archivePlaybook: controls.archive,
  savePlaybookVersion: controls.save,
  extractPlaybookGuidelines: controls.extract,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (q: unknown) => q,
  useQueryClient: () => ({ invalidateQueries: controls.invalidate }),
}));
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  host = document.createElement("div");
  root = createRoot(host);
  act(() => root.render(<PlaybooksPanel />));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
function button(label: string) {
  return [...host.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(label));
}
async function click(label: string) {
  await act(async () => button(label)!.click());
}
it("makes another creator’s playbook readable without offering writes", async () => {
  await click("owner guide");
  expect(host.textContent).toContain("Only the playbook creator");
  expect(host.querySelector("textarea")?.readOnly).toBe(true);
  expect(host.querySelector("textarea")?.value).toBe("Saved process");
  expect(host.querySelector("#playbook-change-note")).toBeNull();
  expect(button("Save new version")).toBeUndefined();
  expect(button("Archive")).toBeUndefined();
  await click("Versions");
  expect(host.textContent).toContain("First process");
  expect(button("Restore")).toBeUndefined();
  expect(button("View in editor")).toBeUndefined();
  await click("Guidelines");
  expect(button("Extract")).toBeUndefined();
  expect(controls.save).not.toHaveBeenCalled();
  expect(controls.archive).not.toHaveBeenCalled();
  expect(controls.extract).not.toHaveBeenCalled();
});
it("keeps version creation and history available to the author", async () => {
  controls.save.mockResolvedValue({ id: "next", version: 3 });
  controls.extract.mockResolvedValue({ guidelines: [] });
  await click("manager guide");
  const input = host.querySelector("textarea")!;
  expect(input.readOnly).toBe(false);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
      input,
      "New process",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Save new version");
  expect(controls.save).toHaveBeenCalledWith(
    expect.objectContaining({
      created_by: "manager",
      current: expect.objectContaining({ content: "Saved process" }),
    }),
    "manager",
    "New process",
    "",
  );
  expect(controls.extract).toHaveBeenCalledWith("next");
  await click("Versions");
  expect(button("Restore")).toBeDefined();
});
