import { beforeEach, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { Rep } from "@/lib/coaching/types";
import { createRep, repsQuery, setAgentStatus } from "@/lib/queries";

const db = vi.hoisted(() => ({
  from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  range: vi.fn(),
  insert: vi.fn(),
  update: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("@/lib/guest", () => ({ guestStore: { get: () => ({ isGuest: false }) } }));
vi.mock("@/lib/invokeEdge", () => ({ invokeEdge: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

it("creates profiles without INSERT RETURNING and uses a distinct ID for each save", async () => {
  db.insert.mockResolvedValue({ error: null });
  const profiles = await Promise.all(
    ["A", "B", "C", "D", "E"].map((name) => createRep("org", "manager", " " + name + " ")),
  );
  expect(new Set(profiles.map((rep) => rep.id)).size).toBe(5);
  expect(db.from).toHaveBeenCalledWith("reps");
  expect(db.insert).toHaveBeenNthCalledWith(4, {
    organization_id: "org",
    created_by: "manager",
    name: "D",
    id: profiles[3].id,
  });
  expect(db.select).not.toHaveBeenCalled();
});
it("keeps access checks and explains permission failures", async () => {
  db.insert.mockResolvedValueOnce({ error: { code: "42501", message: "row-level security" } });
  await expect(createRep("org", "user", "Sam")).rejects.toThrow("manager access");
  await expect(createRep("org", "user", "  ")).rejects.toThrow("name");
  expect(db.insert).toHaveBeenCalledTimes(1);
});
it("loads all active representatives across API pages, with stable ordering for equal names", async () => {
  const rows = Array.from({ length: 1004 }, (_, i) => ({ id: String(i), name: "Sam" }));
  db.range.mockImplementation((start: number, end: number) =>
    Promise.resolve({ data: rows.slice(start, end + 1), error: null }),
  );
  const roster = await new QueryClient().fetchQuery(repsQuery("org"));
  expect(roster).toEqual(rows);
  expect(db.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(db.eq).toHaveBeenCalledWith("status", "active");
  expect(db.order).toHaveBeenCalledWith("id");
  expect(db.range).toHaveBeenCalledTimes(3);
});

const profile: Rep = {
  id: "rep",
  organization_id: "org",
  created_by: "manager",
  name: "Sam",
  status: "active",
  email: null,
  playbook_id: null,
  created_at: "2026-12-01",
  updated_at: "2026-12-15",
};
it("archives and restores only the selected profile at the confirmed revision", async () => {
  db.maybeSingle
    .mockResolvedValueOnce({ data: { id: "rep", status: "archived" } })
    .mockResolvedValueOnce({ data: { id: "rep", status: "active" } });
  await setAgentStatus("org", profile, "archived");
  expect(db.from).toHaveBeenCalledWith("reps");
  expect(db.update).toHaveBeenCalledWith({ status: "archived" });
  expect(db.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(db.eq).toHaveBeenCalledWith("id", "rep");
  expect(db.eq).toHaveBeenCalledWith("updated_at", profile.updated_at);
  expect(db.eq).toHaveBeenCalledWith("status", "active");
  await setAgentStatus("org", { ...profile, status: "archived" }, "active");
  expect(db.update).toHaveBeenLastCalledWith({ status: "active" });
  expect(db.eq).toHaveBeenCalledWith("status", "archived");
});
it("rejects cross-workspace changes and never reports success for stale or denied writes", async () => {
  await expect(setAgentStatus("another", profile, "archived")).rejects.toThrow("Refresh");
  expect(db.update).not.toHaveBeenCalled();
  db.maybeSingle
    .mockResolvedValueOnce({ data: null })
    .mockResolvedValueOnce({ error: { code: "42501" } });
  await expect(setAgentStatus("org", profile, "archived")).rejects.toThrow("profile changed");
  await expect(setAgentStatus("org", profile, "archived")).rejects.toThrow("no longer manage");
});
