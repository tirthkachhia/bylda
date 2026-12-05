// @vitest-environment node
import { beforeAll, afterAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
let db: PGlite;
const id = (n: number) => `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  org = id(1),
  rep = id(2);
const snapshot = {
  version: "behavior-step-v1",
  transcript_text: "Customer: A safe rollout. Rep: What matters most?",
  structured_turns: null,
  speaker_segments: null,
  request_id: null,
};
const complete = {
  version: "behavior-step-v1",
  totalChunks: 1,
  chunks: [{ verified: true }],
  pending: null,
};
async function fixture(n: number) {
  await db.exec("reset role");
  const call = id(n),
    transcript = id(n + 100);
  await db.query("insert into calls values($1,$2,$3,$4)", [call, org, rep, {}]);
  await db.query(
    "insert into call_transcripts(id,organization_id,call_id,transcript_text) values($1,$2,$3,$4)",
    [transcript, org, call, snapshot.transcript_text],
  );
  return { call, transcript };
}
async function claim(call: string, transcript: string, source: Record<string, unknown> = snapshot) {
  return (
    await db.query<{
      value: { state: string; token: string; checkpoint: unknown; parameters: unknown };
    }>("select claim_native_analysis_progress($1,$2,$3) value", [call, transcript, source])
  ).rows[0].value;
}
async function save(
  call: string,
  token: string,
  checkpoint: unknown,
  parameters: unknown = { context: "frozen" },
) {
  return db.query("select save_native_analysis_progress($1,$2,$3,$4)", [
    call,
    token,
    parameters,
    checkpoint,
  ]);
}
async function publish(call: string, transcript: string, token: string) {
  return db.query<{ value: boolean }>(
    "select complete_native_analysis_progress($1,null,null,$2,$3,$4,'hash','{\"result\":\"verified\"}') value",
    [token, org, call, transcript],
  );
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create table organizations(id uuid primary key);create table calls(id uuid primary key,organization_id uuid,rep_id uuid,metadata jsonb);
    create table call_transcripts(id uuid primary key,organization_id uuid,call_id uuid,transcript_text text,structured_turns jsonb,speaker_segments jsonb,created_at timestamptz default now());
    create table published(call_id uuid,result jsonb);
    create function complete_call_analysis(p_job_id uuid,p_attempt_token uuid,p_organization_id uuid,p_call_id uuid,p_transcript_id uuid,p_transcript_hash text,p_result jsonb) returns boolean language plpgsql as $$begin insert into published values(p_call_id,p_result);return true;end$$;
    insert into organizations values('${org}');`);
  await db.exec(
    readFileSync("supabase/migrations/20261205000003_resumable_behavior_analysis.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/20261205000004_native_analysis_lease_guard.sql", "utf8"),
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});
it("retains reviewed checkpoints and frozen context across retries without publishing partial data", async () => {
  const { call, transcript } = await fixture(10),
    first = await claim(call, transcript);
  expect(first.state).toBe("acquired");
  expect((await claim(call, transcript)).state).toBe("busy");
  await expect(save(call, id(999), {})).rejects.toThrow("no longer current");
  await save(call, first.token, { ...complete, pending: { awaiting: "review" }, chunks: [] });
  await expect(
    db.query("select save_native_analysis_progress($1,null,null,null)", [call]),
  ).rejects.toThrow("no longer current");
  const next = await claim(call, transcript);
  expect(next.parameters).toEqual({ context: "frozen" });
  expect(next.checkpoint).toMatchObject({ pending: { awaiting: "review" } });
  await expect(publish(call, transcript, next.token)).rejects.toThrow("incomplete");
  expect((await db.query("select * from published where call_id=$1", [call])).rows).toHaveLength(0);
});
it("rejects old leases and resumes the last committed checkpoint after expiry", async () => {
  const { call, transcript } = await fixture(20),
    first = await claim(call, transcript);
  await save(call, first.token, { ...complete, chunks: [], pending: { extracted: true } });
  const running = await claim(call, transcript);
  await db.query(
    "update coaching_analysis_progress set lease_expires_at=now()-interval '1 second' where call_id=$1",
    [call],
  );
  const resumed = await claim(call, transcript);
  expect(resumed.token).not.toBe(running.token);
  expect(resumed.checkpoint).toMatchObject({ pending: { extracted: true } });
  await expect(save(call, running.token, complete)).rejects.toThrow("no longer current");
});
it("publishes only complete current-source checkpoints and caches duplicate delivery", async () => {
  const { call, transcript } = await fixture(30),
    first = await claim(call, transcript);
  await save(call, first.token, complete);
  const final = await claim(call, transcript);
  expect((await publish(call, transcript, final.token)).rows[0].value).toBe(true);
  expect((await claim(call, transcript)).state).toBe("completed");
  expect((await db.query("select * from published where call_id=$1", [call])).rows).toHaveLength(1);
  await db.query(
    'update calls set metadata=\'{"behavior_request_id":"new-request"}\' where id=$1',
    [call],
  );
  expect(
    (await claim(call, transcript, { ...snapshot, request_id: "new-request" })).checkpoint,
  ).toBeNull();
});
it("invalidates retained work after source changes or rep reassignment and cannot publish stale data", async () => {
  const { call, transcript } = await fixture(40),
    first = await claim(call, transcript);
  await save(call, first.token, complete);
  const final = await claim(call, transcript);
  await db.query("update call_transcripts set speaker_segments='[]' where id=$1", [transcript]);
  await expect(publish(call, transcript, final.token)).rejects.toThrow("no longer current");
  const changed = await claim(call, transcript, { ...snapshot, speaker_segments: [] });
  expect(changed.checkpoint).toBeNull();
  await db.query("update calls set rep_id=$2 where id=$1", [call, id(3)]);
  await expect(save(call, changed.token, complete)).rejects.toThrow("no longer current");
  expect(
    (await claim(call, transcript, { ...snapshot, speaker_segments: [] })).checkpoint,
  ).toBeNull();
});
it("keeps checkpoint context and service-only operations inaccessible to ordinary sessions", async () => {
  await db.exec("set role authenticated");
  await expect(db.query("select * from coaching_analysis_progress")).rejects.toThrow(
    "permission denied",
  );
  await expect(
    db.query("select claim_native_analysis_progress($1,$2,$3)", [id(10), id(110), snapshot]),
  ).rejects.toThrow("permission denied");
  await db.exec("reset role");
});
