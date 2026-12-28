// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { consumeCronTicket } from "../../../supabase/functions/_shared/cron-ticket";

const db = new PGlite();
const url = "https://abcdefghijklmnopqrst.supabase.co";
beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema cron; create schema net;
    create table cron.job(jobid bigint, jobname text, username text default current_user, command text default 'original');
    insert into cron.job(jobid,jobname) values (1,'sequence-runner-15min'),(2,'forecast-rollup-nightly'),(3,'cs-health-nightly'),(4,'bylda-coaching-health');
    create function cron.alter_job(job_id bigint,command text) returns void language sql as $$
      update cron.job set command=$2 where jobid=$1
    $$;
    create table net.requests(id bigserial primary key, url text, headers jsonb, body jsonb);
    create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$
      insert into net.requests(url,headers,body) values ($1,$2,$3) returning id
    $$;
    set app.settings.supabase_url = '${url}';
  `);
  await db.exec(
    readFileSync("supabase/migrations/20261228000202_scheduled_function_tickets.sql", "utf8"),
  );
}, 30000);
afterAll(async () => {
  await db.close();
});

it("dispatches only the three existing jobs and binds one-use tickets to each function", async () => {
  const { rows } = await db.query<{ command: string }>(
    "select command from cron.job order by jobid",
  );
  expect(rows[3].command).toBe("original");
  for (const [index, slug] of (
    ["sequence-runner", "forecast-rollup", "cs-health"] as const
  ).entries()) {
    await db.exec(rows[index].command);
    const {
      rows: [sent],
    } = await db.query<{ url: string; headers: Record<string, string>; body: unknown }>(
      "select * from net.requests order by id desc limit 1",
    );
    expect(sent.url).toBe(url + "/functions/v1/" + slug);
    expect(sent.body).toEqual({ internal: true });
    expect(sent.headers).not.toHaveProperty("Authorization");
    const req = new Request(sent.url, { headers: sent.headers });
    const admin = {
      rpc: async (name: string, params: Record<string, string>) => {
        expect(name).toBe("consume_bylda_cron_ticket");
        const { rows } = await db.query<{ ok: boolean }>(
          "select public.consume_bylda_cron_ticket($1,$2) ok",
          [params.p_slug, params.p_ticket],
        );
        return { data: rows[0].ok, error: null };
      },
    } as unknown as Parameters<typeof consumeCronTicket>[1];
    await db.exec("set role service_role");
    try {
      expect(
        await consumeCronTicket(req, admin, slug === "cs-health" ? "sequence-runner" : "cs-health"),
      ).toBe(false);
      expect(await consumeCronTicket(req, admin, slug)).toBe(true);
      expect(await consumeCronTicket(req, admin, slug)).toBe(false);
    } finally {
      await db.exec("reset role");
    }
  }
});

it("rejects expired tickets and prevents client roles from dispatching or redeeming", async () => {
  await db.exec(`select bylda_cron.dispatch('${url}','cs-health');
    update bylda_cron.pending set expires_at=now()-interval '1 minute'`);
  expect(
    (
      await db.query(
        "select public.consume_bylda_cron_ticket(slug,ticket) ok from bylda_cron.pending",
      )
    ).rows,
  ).toEqual([{ ok: false }]);
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    try {
      await expect(
        db.exec("select public.consume_bylda_cron_ticket('cs-health',null)"),
      ).rejects.toThrow(/permission denied/);
      await expect(db.exec("select * from bylda_cron.pending")).rejects.toThrow(
        /permission denied/,
      );
      await expect(db.exec(`select bylda_cron.dispatch('${url}','cs-health')`)).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await db.exec("reset role");
    }
  }
});
