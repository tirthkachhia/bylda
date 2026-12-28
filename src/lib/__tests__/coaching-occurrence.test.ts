import { it, expect } from "vitest";
import { importCall } from "../../../supabase/functions/_shared/import-call";
const id = "00000000-0000-0000-0000-000000000004";
async function upload(started_at?: unknown) {
  let row: Record<string, unknown> | undefined;
  const client = {
    from(table: string) {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: () => ({ data: table === "organization_members" ? {} : null }),
        insert: (v: Record<string, unknown>) => {
          if (table === "calls") row = v;
          return { error: null };
        },
      };
      return q;
    },
  };
  const response = await importCall(
    client as never,
    { id },
    {
      organization_id: id,
      import_id: id,
      transcript: "Test transcript",
      consent: true,
      started_at,
    },
  );
  return { row, status: response.status };
}
it("keeps explicit manual times and leaves unknown times unknown", async () => {
  const date = "2024-02-29T17:13:12.000Z";
  expect((await upload(date)).row?.started_at).toBe(date);
  expect((await upload()).row).not.toHaveProperty("started_at");
});
it.each([
  "2025-02-29T17:13:12.000Z",
  "2023-11-01",
  "not a time",
  false,
  "2999-01-01T00:00:00.000Z",
])("rejects invalid or future timestamps before inserting %s", async (value) => {
  expect(await upload(value)).toEqual({ row: undefined, status: 400 });
});
