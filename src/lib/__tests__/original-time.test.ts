// @vitest-environment node
import { expect, it, vi, afterEach } from "vitest";
import { importRecording, queueRecordings } from "../coaching/import-one";
import { importCall } from "../../../supabase/functions/_shared/import-call";
import { originalTime } from "../coaching/original-time";
import { matchCallLog } from "../coaching/call-time-log";

const id = "00000000-0000-0000-0000-000000000001",
  sid = "CA" + "a".repeat(32);
const record = { id, filename: sid + ".mp3", created_at: "2025-03-01T23:01:19Z" };
afterEach(() => {
  vi.unstubAllGlobals();
});
it.each([
  "2025-02-29T17:00",
  "2025-05-01T24:01",
  "2024-01-01",
  "2999-01-01T00:00",
  "2024-01-01T00:00+16:00",
  "2024-01-01T00:00-00:00",
])("rejects impossible or uncertain dates %s", (value) => {
  expect(() => originalTime(value)).toThrow();
});
it("round-trips a local calendar time and uses explicit offsets in repeated hours", () => {
  expect(originalTime("2024-02-29T11:00")).toBe(new Date(2024, 1, 29, 11).toISOString());
  expect(originalTime("2024-11-03T01:30-0400")).toBe("2024-11-03T05:30:00.000Z");
  expect(originalTime("2024-11-03T01:30-0500")).toBe("2024-11-03T06:30:00.000Z");
});
it("keeps retries on the original time and rejects invalid input before storage", async () => {
  const file = new File(["binary"], "call.mp3");
  const [initial] = await queueRecordings([], [file]);
  const [retry] = await queueRecordings(
    [{ ...initial, status: "failed", startedAt: "2024-02-29T09:00" }],
    [file],
  );
  expect(retry.startedAt).toBe("2024-02-29T09:00");
  const upload = vi.fn(),
    invoke = vi.fn();
  await expect(
    importRecording(
      { organizationId: id, userId: id, repId: id, file, startedAt: "2025-02-29T10:00" },
      { upload, invoke },
    ),
  ).rejects.toThrow();
  expect(upload).not.toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
});
it.each(["mp3", "txt"])(
  "preserves chosen time from client through the shared %s handler and never infers a blank one",
  async (ext) => {
    vi.stubGlobal("Deno", { env: { get: () => undefined } });
    const saved: Record<string, unknown>[] = [];
    const client = {
      from(name: string) {
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: () => ({
            data: ["organization_members", "reps"].includes(name) ? { id } : null,
          }),
          insert: (row: Record<string, unknown>) => {
            if (name === "calls") saved.push(row);
            return { error: null };
          },
        };
        return q;
      },
      storage: { from: () => ({ createSignedUrl: () => ({ data: { signedUrl: "offline" } }) }) },
    };
    const input = {
      file: new File(["test"], "file." + ext),
      organizationId: id,
      userId: id,
      repId: id,
    };
    for (const startedAt of ["2024-02-29T15:07", ""]) {
      await importRecording(
        { ...input, startedAt },
        {
          upload: async () => ({ error: null }),
          invoke: async (name, body) => {
            if (name !== "import-call") return { data: { ok: true }, error: null };
            const res = await importCall(client as never, { id }, body);
            return { data: await res.json(), error: null };
          },
        },
      );
    }
    expect(saved).toHaveLength(2);
    expect(saved[0].started_at).toEqual(new Date(2024, 1, 29, 15, 7).toISOString());
    expect(saved[1]).not.toHaveProperty("started_at");
  },
);
const csv = "Call SID,Start Time\n";
it("reads a quoted provider date and matches only a unique full SID", () => {
  const data = csv + sid + ',"Thu, 29 Feb 2024 16:30:00 +0100"';
  expect(matchCallLog(data, [record])).toEqual([
    { id, time: "2024-02-29T15:30:00.000Z", suffix: "aaaaaaaa" },
  ]);
  expect(matchCallLog(data, [record, { ...record, id: "copy" }])).toEqual([]);
  expect(matchCallLog(data, [{ ...record, filename: "copy-" + record.filename }])).toEqual([]);
  expect(matchCallLog(data + "\n" + sid + ",2024-02-29T13:00:00Z", [record])).toEqual([]);
});
it.each([
  "2024-02-29T11:00",
  "2024-02-29",
  "2025-02-29T16:00:00Z",
  "2025-03-02T00:00:00Z",
  "=TODAY()",
])("skips unsupported or later time %s", (value) => {
  expect(matchCallLog(csv + sid + "," + value, [record])).toEqual([]);
});
it("ignores unrelated columns and rejects duplicate headers", () => {
  expect(
    matchCallLog("sid,start_time,extra\n" + sid + ",2024-02-29 15:30:00 UTC,unused", [record]),
  ).toEqual([{ id, time: "2024-02-29T15:30:00.000Z", suffix: "aaaaaaaa" }]);
  expect(() => matchCallLog("sid,start_time,Start Time\n" + sid + ",a,b", [record])).toThrow();
});
