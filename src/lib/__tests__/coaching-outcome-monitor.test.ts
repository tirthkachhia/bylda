// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";
it("schedules bounded daily snapshots per current profile and expires history", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
 create role anon; create role authenticated; create schema coaching_ops; create schema cron;
 create table cron.jobs(name text, timing text, body text);
 create function cron.schedule(text,text,text) returns void language sql as $$ insert into cron.jobs values ($1,$2,$3) $$;
 create table reps(id uuid primary key,organization_id uuid,excluded_from_metrics boolean default false);
 create table sales_context_versions(organization_id uuid,version int,created_at timestamptz,context jsonb);
 create table coaching_sales_links(organization_id uuid,rep_id uuid,removed_at timestamptz,linked_at timestamptz);
 create function public.coaching_outcome_evaluation(uuid,uuid,int,timestamptz,timestamptz) returns jsonb language plpgsql as $$
 begin
 if $5-$4<>interval '30 days' or $3<>1 then raise exception 'bad split'; end if;
 return '{"rows": []}';
 end $$;
 insert into reps select md5(i::text)::uuid,md5('org')::uuid,false from generate_series(1,27) i;
 insert into sales_context_versions values(md5('org')::uuid,1,now()-interval '75 days','{"enabled":true}');
 insert into coaching_sales_links select organization_id,id,null,now()-interval '40 days' from reps;
 update reps set excluded_from_metrics=true where id=md5('27')::uuid;
 `);
    await db.exec(
      readFileSync("supabase/migrations/20261228000111_coaching_outcome_monitor.sql", "utf8"),
    );
    const evaluate = async () =>
      (await db.query<{ n: number }>("select coaching_ops.evaluate_outcomes() n")).rows[0].n;
    expect(await evaluate()).toBe(25);
    expect(await evaluate()).toBe(1);
    expect(await evaluate()).toBe(0);
    expect(
      (await db.query("select * from coaching_ops.outcome_history where report?'rows'")).rows,
    ).toHaveLength(26);
    expect((await db.query("select * from cron.jobs")).rows).toHaveLength(1);
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','coaching_ops.evaluate_outcomes()','EXECUTE') ok",
        )
      ).rows,
    ).toEqual([{ ok: false }]);
    await db.exec(`update coaching_ops.outcome_history set evaluated_on=evaluated_on-90;
 insert into sales_context_versions values(md5('org')::uuid,2,now()-interval '1 day','{"enabled":false}');`);
    expect(await evaluate()).toBe(0);
    expect((await db.query("select * from coaching_ops.outcome_history")).rows).toHaveLength(0);
  } finally {
    await db.close();
  }
}, 30000);
