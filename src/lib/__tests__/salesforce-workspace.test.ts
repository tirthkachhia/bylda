// @vitest-environment node
import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { syncSalesforce } from "../queries";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), invoke: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: mocks.createClient }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: mocks.invoke } },
}));
const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const actor = "manager";
const rpc = vi.fn();
const writes = new Map<string, string>();
let handle: (request: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal("Deno", {
    env: { get: (name: string) => name },
    serve: (handler: typeof handle) => {
      handle = handler;
    },
  });
  // Load the actual Edge entry point with its remote SDK and runtime replaced.
  const entry = "../../../supabase/functions/sync-salesforce/index.ts";
  await import(entry);
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  writes.clear();
  rpc.mockResolvedValue({
    data: JSON.stringify({
      access_token: "fixture",
      instance_url: "https://fixture.salesforce.com",
    }),
  });
  mocks.createClient.mockReturnValue({
    auth: { getUser: async () => ({ data: { user: { id: actor } } }) },
    rpc,
    from(table: string) {
      const filters: Record<string, string> = {};
      const query = {
        select: () => query,
        eq: (key: string, value: string) => {
          filters[key] = value;
          return query;
        },
        maybeSingle: async () => {
          expect(table).toBe("organization_members");
          expect(filters.user_id).toBe(actor);
          const id = [first, second].find((org) => org === filters.organization_id);
          return { data: id ? { organization_id: id } : null };
        },
        upsert: (rows: Record<string, string>[], options: { onConflict: string }) => {
          const orgKey = table === "contacts" ? "org_id" : "organization_id";
          expect(options.onConflict).toBe(orgKey + ",external_source,external_id");
          for (const row of rows)
            writes.set(
              [table, row[orgKey], row.external_source, row.external_id].join("/"),
              row.user_id,
            );
          return { select: async () => ({ data: rows }) };
        },
      };
      return query;
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/services/data/"))
        return Response.json([{ version: "1", url: "/fixture" }]);
      return Response.json({
        done: true,
        records: [{ Id: decodeURIComponent(url).includes("FROM Contact ") ? "person" : "deal" }],
      });
    }),
  );
  mocks.invoke.mockImplementation(async (name, { body }) => {
    expect(name).toBe("sync-salesforce");
    const result = await post(body);
    return { data: await result.json() };
  });
});
function post(body: unknown) {
  return handle(
    new Request("https://local.example.test/sync-salesforce", {
      method: "POST",
      headers: { Authorization: "Bearer fixture" },
      body: JSON.stringify(body),
    }),
  );
}
it("binds both Salesforce record types to the clicked membership and preserves per-workspace identity", async () => {
  expect(await syncSalesforce(second)).toMatchObject({
    contacts_imported: 1,
    opportunities_imported: 1,
  });
  await syncSalesforce(second);
  expect([...writes.keys()]).toEqual([
    "contacts/" + second + "/salesforce/person",
    "leads/" + second + "/salesforce/deal",
  ]);
  await syncSalesforce(first);
  expect(writes.size).toBe(4);
  expect([...writes.values()]).toEqual([actor, actor, actor, actor]);
  expect(rpc).toHaveBeenCalledWith(
    "get_user_integration",
    expect.objectContaining({ _user_id: actor, _integration_key: "salesforce" }),
  );
});
it("stops before reading a provider connection if the selected membership is missing", async () => {
  await expect(syncSalesforce("")).rejects.toThrow("Select a workspace");
  expect(mocks.invoke).not.toHaveBeenCalled();
  expect((await post({})).status).toBe(400);
  expect((await post({ org_id: "invalid" })).status).toBe(400);
  expect((await post({ org_id: "00000000-0000-4000-8000-000000000003" })).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(writes.size).toBe(0);
});
