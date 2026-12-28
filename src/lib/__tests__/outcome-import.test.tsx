import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { reviewOutcomeCsv, parseOutcomeCsv } from "../coaching/outcomes";
import { OutcomeImport } from "@/components/app/coaching/OutcomeImport";

const mocks = vi.hoisted(() => ({
  session: { currentOrgId: "org", user: { id: "user" } },
  permission: true,
  download: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  read: vi.fn(),
  invalidate: vi.fn(),
  filter: vi.fn(),
  select: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => mocks.session }));
vi.mock("@/lib/queries", () => ({ coachingManagerPermissionQuery: () => ({}) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
  useQuery: () => ({ data: mocks.permission }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}));
vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../download")>()),
  downloadFile: mocks.download,
}));

const id = "aaad1234-1234-1234-1234-123456789aaa";
const header = "call_id,outcome,occurred_at,source_reference";
const row = id + ",placed,2026-11-02,record";
const file = header + "\n" + row;
it("normalizes spreadsheet headings and equivalent times, preserving distinct source records", () => {
  const batch = reviewOutcomeCsv(
    `\uFEFFCall ID;Outcome;Occurred At;Source Reference\r\n${id.toUpperCase()};Application completed;2026-11-02T01:00:00+01:00;Ref\r\n${id};application_completed;2026-11-02;Ref\r\n${id};application_completed;2026-11-02;Ref B`,
  );
  expect(batch.duplicates).toBe(1);
  expect(batch.rows).toHaveLength(2);
  expect(batch.rows[0]).toEqual({
    call_id: id,
    outcome: "application_completed",
    occurred_at: "2026-11-02T00:00:00.000Z",
    source_reference: "Ref",
  });
});
it("reports multiple errors together without overlooking later invalid rows", () => {
  const result = reviewOutcomeCsv(
    file + "\n\n" + "-".repeat(36) + ",invalid,2026-02-31,reference\n" + row + ",extra",
  );
  expect(result.issues).toHaveLength(2);
  expect(result.issues[0]).toMatch(/Row 4.*call_id.*unsupported.*date/);
  expect(result.issues[1]).toMatch(/Row 5.*columns/);
});
it.each([
  "2026-12-12T12:00:00",
  "2026-02-30",
  "2026-00-31T00:00Z",
  "2026-12-12T24:00Z",
  "2026-02-29",
  "0000-01-01",
])("rejects ambiguous or invalid date %s", (date) => {
  expect(() => parseOutcomeCsv(file.replace("2026-11-02", date))).toThrow("ISO date");
});
it("prevents ambiguous headers, broken quoting, oversized batches and encoding errors", () => {
  expect(() => parseOutcomeCsv(header + ",Call ID\n" + row + "," + id)).toThrow("unique");
  expect(() => parseOutcomeCsv(file.replace("record", '"broken'))).toThrow("quotes");
  expect(() => parseOutcomeCsv(header + "\n" + Array(501).fill(row).join("\n"))).toThrow("500");
  expect(() => parseOutcomeCsv(file + "\u0000")).toThrow("UTF-8");
  expect(() => parseOutcomeCsv(file + "r".repeat(501))).toThrow("500 characters");
});

let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
const button = (text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === text);
async function choose(csv: string) {
  const input = host.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", {
    value: [{ name: "outcomes.csv", size: csv.length, text: () => Promise.resolve(csv) }],
    configurable: true,
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const render = async () => act(async () => root.render(<OutcomeImport />));
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.permission = true;
  mocks.session.currentOrgId = "org";
  mocks.from.mockImplementation(() => ({
    select: mocks.select.mockReturnThis(),
    eq: mocks.filter.mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    abortSignal: mocks.read,
  }));
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
it("downloads a scoped template, skips untouched lines and checks entered call IDs", async () => {
  await render();
  mocks.read.mockResolvedValueOnce({
    data: [
      { id, started_at: "2026-10-30", duration: 10 },
      { id: "bbbd1234-1234-1234-1234-123456789aaa", created_at: "2026-10-28", duration: null },
    ],
  });
  await act(async () => button("Template with recent call IDs")!.click());
  expect(mocks.filter).toHaveBeenCalledWith("organization_id", "org");
  expect(mocks.select).toHaveBeenCalledWith("id,started_at,created_at,duration");
  const csv = mocks.download.mock.calls[0][1] as string;
  expect(() => parseOutcomeCsv(csv)).toThrow("Fill in");
  mocks.read.mockResolvedValueOnce({ data: [{ id }] });
  await choose(csv.replace('"","","",', '"approved","2026-10-30","",'));
  expect(host.textContent).toContain("1 unused");
  expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(button("Save 1 outcome")).toBeDefined();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("retains the same rows across access-check errors and lost save receipts", async () => {
  await render();
  mocks.read.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ data: [{ id }] });
  await choose(file + "\n" + row);
  expect(button("Save 1 outcome")).toBeUndefined();
  await act(async () => button("Retry call check")!.click());
  mocks.rpc
    .mockResolvedValueOnce({ error: { message: "ambiguous" } })
    .mockResolvedValueOnce({ data: 0 });
  await act(async () => button("Save 1 outcome")!.click());
  expect(host.querySelector("[role=alert]")?.textContent).toContain("could not be confirmed");
  await act(async () => button("Retry import")!.click());
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
  expect(mocks.rpc.mock.calls[1]).toEqual(mocks.rpc.mock.calls[0]);
  expect(mocks.rpc).toHaveBeenCalledWith("import_coaching_outcomes", {
    p_org: "org",
    p_rows: parseOutcomeCsv(file),
  });
  expect(host.textContent).toContain("0 imported. 2 exact duplicates skipped");
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["recorded-outcomes", "org"] });
  expect(host.querySelector("table")).toBeNull();
});
it("blocks malformed and inaccessible rows, allows reselecting the corrected file, and clears previews when the workspace changes", async () => {
  await render();
  await choose(file + "\n" + row.replace("placed", "won"));
  expect(mocks.read).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Row 3");
  mocks.read.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [{ id }] });
  await choose(file);
  expect(host.textContent).toContain("Row 2");
  expect(button("Save 1 outcome")).toBeUndefined();
  await choose(file);
  expect(button("Save 1 outcome")).toBeDefined();
  mocks.session.currentOrgId = "other";
  await render();
  expect(host.textContent).not.toContain(id);
  expect(button("Save 1 outcome")).toBeUndefined();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("does not expose downloads or upload controls without manager permission", async () => {
  mocks.permission = false;
  await render();
  expect(host.querySelector("input,button")).toBeNull();
  expect(host.textContent).toContain("manager");
});
it("uses only the visible call IDs supplied by the Calls view for an empty outcome template", async () => {
  const second = "bbbd1234-1234-1234-1234-123456789aaa";
  await act(async () => root.render(<OutcomeImport callIds={[id, second, id]} />));
  await act(async () => button("Template with visible call IDs")!.click());
  expect(mocks.from).not.toHaveBeenCalled();
  const csv = mocks.download.mock.calls[0][1] as string;
  expect(csv.split("\r\n")).toHaveLength(3);
  expect(csv).toContain(`"${id}","","",""`);
  expect(csv).toContain(`"${second}","","",""`);
  const result = reviewOutcomeCsv(csv.replace('"","",""', '"placed","2026-10-22",""'));
  expect(result.unused).toBe(1);
  expect(result.rows.map((r) => r.call_id)).toEqual([id]);
});
