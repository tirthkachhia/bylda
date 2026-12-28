// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, afterEach, expect, it } from "vitest";
import { loadRepFocus } from "../../../supabase/functions/_shared/coaching/rep-focus";

const migration = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const id = (n: number) => "11111111-0000-4000-8000-" + String(n).padStart(12, "0");
const org = id(1),
  rep = id(2),
  target = id(3),
  otherOrg = id(4),
  otherRep = id(5);
const db = new PGlite();
const client = {
  async rpc(name: string, p: { p_org: string; p_rep: string; p_call: string }) {
    expect(name).toBe("coaching_rep_history");
    const result = await db.query<{ history: unknown }>(
      "select public.coaching_rep_history($1,$2,$3) history",
      [p.p_org, p.p_rep, p.p_call],
    );
    return { data: result.rows[0].history, error: null };
  },
};
const read = async () => loadRepFocus(client, org, rep, target);
const expected = { skill: "listening", opportunities: 6, missed: 4 };
const buyer = (i: number) => ({
  speaker: "customer",
  text: "We still use paper " + i,
  turn_id: 2 * i,
});
const seller = (i: number) => ({ speaker: "rep", text: "Tell me more " + i, turn_id: 2 * i + 1 });
const source = {
  transcript_text:
    "Customer: We still use paper 0\nRep: Tell me more 0\nBuyer: We still use paper 1\nAgent: Tell me more 1",
  structured_turns: null,
  resolved_turns: [buyer(0), seller(0), buyer(1), seller(1)],
};
async function add(n: number, days: number, seen: boolean, orgId = org, repId = rep) {
  const call = id(n),
    run = id(n + 100),
    transcript = id(n + 200);
  await db.query(
    "insert into calls(id,organization_id,rep_id,started_at) values($1,$2,$3,'2026-01-01'::timestamptz-$4*interval '1 day')",
    [call, orgId, repId, days],
  );
  await db.query("insert into call_transcripts values($1,$2,$3,$4,null,now())", [
    transcript,
    call,
    orgId,
    source.transcript_text,
  ]);
  await db.query(
    "insert into coaching_canonical_runs select $1,organization_id,id,rep_id,$2,'canonical-v1',started_at,now(),$3,'{\"complete\":true,\"withheld\":0}' from calls where id=$4",
    [run, transcript, source, call],
  );
  for (const i of [0, 1]) {
    await db.query(
      "insert into coaching_canonical_observations values($1,$2,$3,$4,$5,'listening',$6,$7,'high',$8)",
      [
        id(n * 10 + 3000 + i),
        orgId,
        repId,
        call,
        run,
        i * 2,
        seen,
        { buyer: [buyer(i)], rep: [seller(i)] },
      ],
    );
  }
}
beforeAll(async () => {
  await db.exec(`
    create role anon;create role authenticated;create role service_role;
    create table reps(id uuid primary key,organization_id uuid,status text default 'active',excluded_from_metrics boolean default false);
    create table calls(id uuid primary key,organization_id uuid,rep_id uuid,started_at timestamptz,created_at timestamptz default now(),status text default 'completed',metadata jsonb default '{}',disposition text,excluded_from_metrics boolean default false);
    create table call_transcripts(id uuid primary key,call_id uuid,organization_id uuid,transcript_text text,structured_turns jsonb,created_at timestamptz,speaker_segments jsonb);
    create table coaching_canonical_runs(id uuid primary key,organization_id uuid,call_id uuid,rep_id uuid,transcript_id uuid,rule_version text,call_occurred_at timestamptz,completed_at timestamptz,source_snapshot jsonb,coverage jsonb);
    create table coaching_canonical_observations(id uuid primary key,organization_id uuid,rep_id uuid,call_id uuid,run_id uuid,behavior_key text,anchor int,observed boolean,confidence text,evidence jsonb,unique(run_id,behavior_key,anchor));
    create table coaching_canonical_disputes(organization_id uuid,event_id uuid,status text);
    create table sales_context_versions(organization_id uuid,version int,context jsonb);
  `);
  await db.exec(
    migration("20261226000001_scoped_coaching_reads").split(
      "create or replace function public.coaching_canonical_call_profiles",
    )[0],
  );
  await db.exec(migration("20261228000101_rep_focus"));
  await db.query("insert into reps(id,organization_id) values($1,$2),($3,$2)", [
    rep,
    org,
    otherRep,
  ]);
  await add(3, 0, false);
  await add(11, 1, false);
  await add(12, 2, false);
  await add(13, 3, true);
}, 15000);
beforeEach(async () => {
  await db.exec("begin");
});
afterEach(async () => {
  await db.exec("rollback");
});
afterAll(async () => {
  await db.close();
});

it("returns an anonymous history only to the service role", async () => {
  for (const role of ["anon", "authenticated"]) {
    const sql =
      "select has_function_privilege($1,'public.coaching_rep_history(uuid,uuid,uuid)','execute') ok";
    expect((await db.query(sql, [role])).rows).toEqual([{ ok: false }]);
  }
  await db.exec("set local role service_role");
  const history = await client.rpc("coaching_rep_history", {
    p_org: org,
    p_rep: rep,
    p_call: target,
  });
  expect(history.data).toEqual(
    [1, 2, 3].map((position) => ({
      skill: "listening",
      position,
      opportunities: 2,
      missed: position === 3 ? 0 : 2,
    })),
  );
  expect(await read()).toEqual(expected);
});
it("excludes current, simultaneous, later, stale, untimed, wrong rep and other tenant records", async () => {
  await add(14, 0, false);
  await add(15, -1, false);
  await add(16, 61, false);
  await add(17, 4, false, otherOrg);
  await add(18, 4, false, org, otherRep);
  await add(19, 4, false);
  await db.query("update calls set started_at=null where id=$1", [id(19)]);
  expect(await read()).toEqual(expected);
  expect(await loadRepFocus(client, org, otherRep, target)).toBeNull();
  expect(await loadRepFocus(client, otherOrg, rep, target)).toBeNull();
  await db.query("update calls set started_at=null where id=$1", [target]);
  expect(await read()).toBeNull();
});
it.each([
  "update calls set excluded_from_metrics=true where id=$1",
  "update calls set status='voicemail' where id=$1",
  "update calls set disposition='DNC' where id=$1",
  "update calls set metadata='{\"opted_out\":true}' where id=$1",
  'update coaching_canonical_runs set coverage=\'{"complete":true,"withheld":1}\' where call_id=$1',
  "update coaching_canonical_runs set rule_version='older' where call_id=$1",
  "update coaching_canonical_runs set rep_id=null where call_id=$1",
  "update call_transcripts set transcript_text='changed' where call_id=$1",
  "update call_transcripts set structured_turns='[]' where call_id=$1",
  "update coaching_canonical_observations set evidence='{}' where call_id=$1",
  "update coaching_canonical_observations set evidence=jsonb_set(evidence,'{rep,0,text}','\"invented\"') where call_id=$1",
  "update coaching_canonical_observations set rep_id=null where call_id=$1",
  "update coaching_canonical_observations set behavior_key='premature' where call_id=$1",
  "update coaching_canonical_runs set source_snapshot=jsonb_set(source_snapshot,'{resolved_turns,2,text}','\"Please don’t call again.\"') where call_id=$1",
])("omits unreliable history after %s", async (sql) => {
  await db.query(sql, [id(11)]);
  expect(await read()).toBeNull();
});
it("excludes disputed runs including unrelated evidence until the finding stands", async () => {
  await db.query("insert into coaching_canonical_disputes values($1,$2,'open')", [org, id(3110)]);
  expect(await read()).toBeNull();
  await db.exec("update coaching_canonical_disputes set status='rejected'");
  expect(await read()).toBeNull();
  await db.exec("update coaching_canonical_disputes set status='upheld'");
  expect(await read()).toEqual(expected);
});
it("rechecks opt-outs and workspace disablement at read time", async () => {
  await db.query("insert into sales_context_versions values($1,1,'{\"enabled\":false}')", [org]);
  expect(await read()).toBeNull();
  await db.query("insert into sales_context_versions values($1,2,'{\"enabled\":true}')", [org]);
  expect(await read()).toEqual(expected);
  await db.query(
    "update call_transcripts set transcript_text='Customer: Remove my number' where call_id=$1",
    [target],
  );
  expect(await read()).toBeNull();
});
it("checks the current rep and call, and ignores a superseded run", async () => {
  await db.query(
    "insert into coaching_canonical_runs select gen_random_uuid(),organization_id,call_id,rep_id,transcript_id,rule_version,call_occurred_at,completed_at+interval '1 second',source_snapshot,coverage from coaching_canonical_runs where call_id=$1",
    [id(11)],
  );
  expect(await read()).toBeNull();
  await add(14, 4, false);
  expect(await read()).toEqual(expected);
  await db.query("update reps set excluded_from_metrics=true where id=$1", [rep]);
  expect(await read()).toBeNull();
});

it.each(["structured_turns", "speaker_segments"])(
  "checks role corrections, rep assignment and refusal against %s",
  async (column) => {
    const structured = column === "structured_turns";
    const turns = structured
      ? source.resolved_turns
      : source.resolved_turns.map((t) => ({
          speaker_side: t.speaker === "customer" ? "Contact" : "close-user",
          transcript: t.text,
        }));
    async function replaceTurns(call: string, value: unknown[]) {
      await db.query("update call_transcripts set " + column + "=$1 where call_id=$2", [
        JSON.stringify(value),
        call,
      ]);
    }
    await replaceTurns(id(11), turns);
    if (structured)
      await db.query(
        "update coaching_canonical_runs set source_snapshot=jsonb_set(source_snapshot,'{structured_turns}',$1::jsonb) where call_id=$2",
        [JSON.stringify(turns), id(11)],
      );
    expect(await read()).toEqual(expected);
    await db.query("update calls set rep_id=$1 where id=$2", [otherRep, id(11)]);
    expect(await read()).toBeNull();
    await db.query("update calls set rep_id=$1 where id=$2", [rep, id(11)]);
    expect(await read()).toEqual(expected);
    await replaceTurns(
      id(11),
      turns.map((t) => ({ ...t, speaker: "rep", speaker_side: "agent" })),
    );
    expect(await read()).toBeNull();
    await replaceTurns(id(11), turns);
    await replaceTurns(target, turns);
    expect(await read()).toEqual(expected);
    await replaceTurns(target, [
      ...turns,
      structured
        ? { speaker: "customer", text: "No more calls." }
        : { role: "Buyer", transcript: "Stop contacting me." },
    ]);
    expect(await read()).toBeNull();
    await replaceTurns(target, turns);
    await db.query("update calls set rep_id=$1 where id=$2", [otherRep, target]);
    expect(await read()).toBeNull();
  },
);
it("keeps workflow explanations and factual answers but catches a later request to stop", async () => {
  const set = async (text: string) =>
    db.query("update call_transcripts set transcript_text=$1 where call_id=$2", [text, target]);
  await set("Buyer: No. We don't call payroll in.\nRep: Should I remove my number?");
  expect(await read()).toEqual(expected);
  await set("Buyer: We don't call payroll in. Please don't  call us again.");
  expect(await read()).toBeNull();
  await set("Buyer: No thank you, we're not interested.");
  expect(await read()).toBeNull();
});
it("rejects anonymous and duplicate anchors and ignores malformed legacy metadata", async () => {
  await db.query("update calls set metadata='[1,2]' where id=$1", [id(11)]);
  expect(await read()).toEqual(expected);
  await db.query(
    "update coaching_canonical_observations set evidence=jsonb_set(evidence,'{rep,0,turn_id}','null') where call_id=$1",
    [id(11)],
  );
  expect(await read()).toBeNull();
});
it("retrieves only the 50 most recent calls within 60 days", async () => {
  for (let i = 4; i <= 51; i++) await add(i + 10, i, true);
  const rows = await client.rpc("coaching_rep_history", { p_org: org, p_rep: rep, p_call: target });
  expect(rows.data).toHaveLength(50);
  expect(await read()).toEqual({ ...expected, opportunities: 100 });
});
it("does not reuse removed speaker labels or apply history to a do-not-call request", async () => {
  const flat = source.resolved_turns.map((t) => t.text).join("\n");
  await db.query(
    "update call_transcripts set transcript_text=$1,speaker_segments=$2 where call_id=$3",
    [flat, JSON.stringify(source.resolved_turns), id(11)],
  );
  await db.query(
    "update coaching_canonical_runs set source_snapshot=jsonb_set(source_snapshot,'{transcript_text}',to_jsonb($1::text)) where call_id=$2",
    [flat, id(11)],
  );
  expect(await read()).toEqual(expected);
  await db.query("update call_transcripts set speaker_segments='[]' where call_id=$1", [id(11)]);
  expect(await read()).toBeNull();
  await add(14, 5, false);
  expect(await read()).toEqual(expected);
  await db.query(
    "update call_transcripts set transcript_text='Buyer: Put us on the do-not-call list.' where call_id=$1",
    [target],
  );
  expect(await read()).toBeNull();
});

it("matches the complete fallback transcript when legacy segments are removed", async () => {
  const flipped = source.transcript_text
    .replace("Customer:", "Rep:")
    .replace("Rep: Tell me more 0", "Customer: Tell me more 0");
  await db.query(
    "update call_transcripts set transcript_text=$1,speaker_segments=$2 where call_id=$3",
    [flipped, JSON.stringify(source.resolved_turns), id(11)],
  );
  await db.query(
    "update coaching_canonical_runs set source_snapshot=jsonb_set(source_snapshot,'{transcript_text}',to_jsonb($1::text)) where call_id=$2",
    [flipped, id(11)],
  );
  expect(await read()).toEqual(expected);
  await db.query("update call_transcripts set speaker_segments=null where call_id=$1", [id(11)]);
  expect(await read()).toBeNull();
});
