// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";
import { audioPressure } from "../../../supabase/functions/_shared/coaching/audio-pressure";
it("distinguishes exhausted balance, request pacing and outages without persisting raw details", async () => {
  const check = (code: string) =>
    audioPressure(
      Response.json(
        { error: { code, message: "tokens per min, private details" } },
        { status: 429, headers: { "retry-after": "82" } },
      ),
    );
  const daily = await audioPressure(
    Response.json(
      {
        error: {
          message: "requests per day (RPD): Limit 1,250, Used 1250. Private customer data.",
        },
      },
      { status: 429 },
    ),
  );
  expect(daily).toEqual({
    http: 429,
    reason: "rate_limit",
    seconds: 0,
    limit: "requests per day",
    requestsPerDay: 1250,
  });
  expect(await check("rate_limit_exceeded")).toEqual({
    http: 429,
    reason: "rate_limit",
    seconds: 82,
    limit: "tokens per min",
  });
  for (const code of [
    "insufficient_quota",
    "credit_balance_exhausted",
    "project_spend_limit_exceeded",
    "organization_usage_limit_exceeded",
    "organization_spend_limit_exceeded",
    "api_key_spend_limit_exceeded",
  ]) {
    expect((await check(code))?.reason).toBe("quota");
  }
  expect((await audioPressure(new Response(null, { status: 503 })))?.reason).toBe("upstream");
  expect(await audioPressure(new Response(null, { status: 413 }))).toBeUndefined();
});
it("defers excess deliveries and makes one recovery probe, preserving completed calls", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create table calls(id uuid primary key,organization_id uuid,user_id uuid,metadata jsonb,excluded_from_metrics boolean default false);
 create table call_transcripts(call_id uuid);create table call_insights(call_id uuid);
 insert into calls select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'{"audio_path":"file"}',false from generate_series(1,5);`);
    for (const path of [
      "20261114000002_transcription_claims",
      "20261228000202_scheduled_function_tickets",
      "20261230042200_transcription_capacity",
      "20261230043100_audio_daily_budget",
      "20261230044600_audio_queue_heartbeat",
      "20261230055000_audio_stereo_lane",
    ])
      await db.exec(readFileSync("supabase/migrations/" + path + ".sql", "utf8"));
    const calls = (await db.query<{ id: string }>("select id from calls")).rows;
    const claim = async (i: number, d: string) =>
      (
        await db.query<{ state: string }>(
          "select claim_coaching_transcription(id,organization_id,user_id,'file',$1) state from calls where id=$2",
          [d, calls[i].id],
        )
      ).rows[0].state;
    const drain = async () => (await db.query("select * from take_audio_queue()")).rows;
    await db.exec("update coaching_audio_capacity set slots=1");
    expect(await claim(0, "first")).toBe("claimed");
    expect(await claim(0, "duplicate")).toBe("busy");
    expect(await claim(1, "overflow")).toBe("busy");
    expect(await drain()).toEqual([]);
    await db.query("select audio_backoff($1,'first','rate_limit',90)", [calls[0].id]);
    await db.query("select release_coaching_transcription($1,'first')", [calls[0].id]);
    expect(await claim(2, "limited")).toBe("busy");
    expect(await drain()).toEqual([]);
    await db.exec("update coaching_audio_capacity set slots=4, paused_until=now()");
    expect(await drain()).toHaveLength(1);
    expect(await drain()).toHaveLength(0);
    await db.query("insert into call_transcripts values($1)", [calls[1].id]);
    expect(await claim(1, "replay")).toBe("saved");
    expect(await claim(3, "probe")).toBe("claimed");
    await db.query("select audio_backoff_budget($1,'probe','rate_limit',634,50)", [calls[3].id]);
    await db.query("select release_coaching_transcription($1,'probe')", [calls[3].id]);
    expect(await claim(4, "early")).toBe("busy");
    await db.exec("update coaching_audio_capacity set paused_until=now(),failures=0");
    expect(await claim(4, "ready")).toBe("claimed");
    const wait = (
      await db.query<{ seconds: number }>(
        "select extract(epoch from (paused_until-now()))::int seconds from coaching_audio_capacity",
      )
    ).rows[0].seconds;
    expect(wait).toBeGreaterThan(1720);
    expect(await drain()).toHaveLength(0);
    await db.exec(`update calls set metadata=metadata||'{"coaching_stage":"queued","transcription_status":"queued","coaching_updated_at":"2000-01-01T00:00:00Z"}'::jsonb;
      select bylda_cron.drain_audio('https://example.invalid');`);
    const refreshed = (
      await db.query<{ id: string }>(
        "select id from calls where (metadata->>'coaching_updated_at')::timestamptz>now()-interval '1 minute'",
      )
    ).rows.map((row) => row.id);
    expect(refreshed.sort()).toEqual([0, 2, 3].map((i) => calls[i].id).sort());
    // A reserved primary slot must not prevent independent WAV work.
    await db.exec(`update calls set metadata=metadata||'{"audio_path":"file.wav"}';
      update coaching_audio_waiting set stereo=true,due_at=now(),sent_until=null;`);
    expect(await drain()).toHaveLength(2);
    expect(await drain()).toHaveLength(0);
    const dual = (
      await db.query<{ call_id: string }>(
        "select call_id from coaching_audio_waiting where sent_until>now()",
      )
    ).rows;
    const reserve = async (id: string) =>
      db.query<{ s: string }>(
        "select claim_coaching_transcription(id,organization_id,user_id,'file.wav','dual') s from calls where id=$1",
        [id],
      );
    for (const d of dual) expect((await reserve(d.call_id)).rows[0].s).toBe("claimed");
    const defer = async (id: string, token: string, reason: string) =>
      (
        await db.query<{ ok: boolean }>("select defer_stereo_audio($1,$2,$3,120) ok", [
          id,
          token,
          reason,
        ])
      ).rows[0].ok;
    expect(await defer(dual[0].call_id, "wrong", "quality")).toBe(false);
    expect(await defer(dual[0].call_id, "dual", "quality")).toBe(true);
    expect(await defer(dual[1].call_id, "dual", "rate_limit")).toBe(true);
    const result = (
      await db.query<{ stereo: boolean; reason: string }>(
        "select stereo,reason from coaching_audio_waiting where stereo_attempts=1 order by reason",
      )
    ).rows;
    expect(result).toEqual([
      { stereo: false, reason: "stereo_quality" },
      { stereo: true, reason: "stereo_rate_limit" },
    ]);
    expect(
      (
        await db.query(
          "select 1 from coaching_audio_capacity where stereo_pause>now() and paused_until>stereo_pause and rpd=50",
        )
      ).rows,
    ).toHaveLength(1);
    await db.exec("set role authenticated");
    await expect(defer(dual[0].call_id, "dual", "quality")).rejects.toThrow(/permission denied/);
    await expect(drain()).rejects.toThrow(/permission denied/);
  } finally {
    await db.close();
  }
}, 15000);
