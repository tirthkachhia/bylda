// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { storedAskScope } from "../bylda-v2/ask-scope";
import { askScopeKey } from "../../../supabase/functions/_shared/coaching/ask-context";

const uuid = (i: number) => "10000000-0000-4000-8000-" + String(i).padStart(12, "0");
const [org, other, user, peer, call, thread] = [1, 2, 3, 4, 5, 6].map(uuid);
it("restores only compatible saved chat scopes, including pre-thread history", () => {
  expect(storedAskScope("workspace::", true, null)).toEqual({ scope: "workspace" });
  expect(storedAskScope("workspace::", false, user)).toBeUndefined();
  expect(storedAskScope("workspace:::thread:bad", true, null)).toBeUndefined();
  expect(
    storedAskScope(askScopeKey({ kind: "personal" }, peer, thread), false, user),
  ).toBeUndefined();
  expect(
    storedAskScope(askScopeKey({ kind: "call", id: call }, user, thread), false, user),
  ).toEqual({ scope: "call:" + call, id: thread });
  expect(storedAskScope(askScopeKey({ kind: "calls" }, peer, thread), true, null)).toEqual({
    scope: "calls:" + peer,
    id: thread,
  });
});

it("lists only the viewer’s visible chats in the selected organization, newest activity first", async () => {
  const db = new PGlite();
  const migration = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
  try {
    await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth;
   create table auth.users(id uuid primary key);
   insert into auth.users values ('${user}'),('${peer}');
   create table organizations(id uuid primary key);
   insert into organizations values ('${org}'),('${other}');
   create function auth.uid() returns uuid language sql stable as $$select '${user}'::uuid$$;
   grant usage on schema auth to authenticated;
   create function public.is_org_member(uuid,uuid) returns boolean language sql stable as $$select true$$;
   create function public.coaching_session_verified() returns boolean language sql stable as $$select current_setting('test.verified')='yes'$$;
   create function public.coaching_can_view_call(uuid,uuid) returns boolean language sql stable as $$select $2 <> '${call}'::uuid$$;
   ${migration("20261114000004_ask_history")}
   alter table public.coaching_ask_history add column snapshot jsonb;
   create table coaching_canonical_runs(id uuid,organization_id uuid,rep_id uuid,call_id uuid,started_at timestamptz,source_snapshot jsonb);
   create table coaching_analysis_runs(like coaching_canonical_runs);
   grant select on coaching_canonical_runs,coaching_analysis_runs to authenticated;
   alter table coaching_canonical_runs enable row level security;
   alter table coaching_analysis_runs enable row level security;
   create policy canonical on coaching_canonical_runs for select to authenticated using(coaching_session_verified() and coaching_can_view_call(organization_id,call_id));
   create policy native on coaching_analysis_runs for select to authenticated using(coaching_session_verified() and coaching_can_view_call(organization_id,call_id));
   insert into coaching_canonical_runs values
    ('${uuid(10)}','${org}','${user}','${call}','2026-01-03','{"transcript_text":"hidden payroll"}'),
    ('${uuid(11)}','${org}','${user}','${uuid(21)}','2026-01-02','{"resolved_turns":[{"text":"Payroll audit"}]}'),
    ('${uuid(12)}','${org}','${user}','${uuid(22)}','2026-01-02','{"transcript_text":"corrected"}');
   insert into coaching_analysis_runs values
    ('${uuid(13)}','${org}','${user}','${uuid(22)}','2026-01-01','{"transcript_text":"stale payroll"}'),
    ('${uuid(14)}','${org}','${peer}','${uuid(23)}','2026-01-03','{"transcript_text":"payroll"}'),
    ('${uuid(15)}','${other}','${user}','${uuid(24)}','2026-01-03','{"transcript_text":"payroll"}');
   ${migration("20261228000124_ask_threads")}
   insert into coaching_ask_history(organization_id,user_id,scope_key,question,answer,citations,call_ids,created_at,snapshot) values
    ('${org}','${user}','workspace::','Original','','[]','{}','2026-01-01',null),
    ('${org}','${user}','workspace::','Update','','[]','{}','2026-01-04',null),
    ('${org}','${user}','workspace:::thread:${thread}','Selected','','[]','{}','2026-01-03','{"branched":true}'),
    ('${org}','${peer}','calls::','Peer','','[]','{}','2026-01-05',null),
    ('${other}','${user}','workspace::','Other org','','[]','{}','2026-01-05',null),
    ('${org}','${user}','calls::','Access revoked','','[]','{${call}}','2026-01-05',null);
    set test.verified='yes'; set role authenticated;
  `);
    const list = () => db.query(`select title from public.coaching_ask_threads('${org}')`);
    const find = (rep: string | null) =>
      db.query("select * from coaching_ask_matches($1,$2,array['Payroll','audit'])", [org, rep]);
    expect((await find(null)).rows).toEqual([
      { run_id: uuid(11), run_kind: "canonical" },
      { run_id: uuid(14), run_kind: "behavior" },
    ]);
    expect((await find(user)).rows).toEqual([{ run_id: uuid(11), run_kind: "canonical" }]);
    expect((await list()).rows).toEqual([{ title: "Original" }, { title: "Branch · Selected" }]);
    await db.exec("set test.verified='no'");
    expect((await list()).rows).toEqual([]);
    expect((await find(null)).rows).toEqual([]);
    await db.exec("set role anon");
    await expect(list()).rejects.toThrow(/permission denied/);
    await expect(find(null)).rejects.toThrow(/permission denied/);
  } finally {
    await db.close();
  }
}, 30000);
