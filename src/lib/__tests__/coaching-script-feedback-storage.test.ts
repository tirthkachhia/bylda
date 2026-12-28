// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  isScriptRating,
  scriptFeedbackReasons,
} from "../../../supabase/functions/_shared/coaching/script-feedback";

it("retains previous votes and restricts feedback to private, predefined reasons on negative votes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema coaching_ops;
      revoke all on schema coaching_ops from public, anon, authenticated;
      create table public.coaching_canonical_runs(id integer primary key, organization_id integer, call_id integer);
      create table public.coaching_script_ratings(
        run_id integer references public.coaching_canonical_runs(id),
        user_id integer, useful boolean not null, updated_at timestamptz not null default now(),
        primary key (run_id, user_id)
      );
      insert into public.coaching_canonical_runs values (1, 10, 100);
      insert into public.coaching_script_ratings (run_id, user_id, useful) values (1, 2, false);
    `);
    await db.exec(
      readFileSync(
        "supabase/migrations/20261228000120_coaching_script_feedback_reasons.sql",
        "utf8",
      ),
    );
    expect((await db.query("select useful, reason from coaching_script_ratings")).rows).toEqual([
      { useful: false, reason: null },
    ]);
    for (const reason of Object.keys(scriptFeedbackReasons)) {
      expect(isScriptRating(false, reason)).toBe(true);
      expect(isScriptRating(true, reason)).toBe(false);
      await db.query("update coaching_script_ratings set reason = $1", [reason]);
    }
    expect(isScriptRating(false, "unrestricted feedback")).toBe(false);
    expect(isScriptRating(false, undefined)).toBe(true);
    expect(isScriptRating(true, null)).toBe(true);
    await expect(
      db.exec("update coaching_script_ratings set reason = 'made_up'"),
    ).rejects.toThrow();
    await expect(db.exec("update coaching_script_ratings set useful = true")).rejects.toThrow();
    expect(
      (
        await db.query(
          "select organization_id, run_id, call_id, reason from coaching_ops.feedback_reasons",
        )
      ).rows,
    ).toEqual([{ organization_id: 10, run_id: 1, call_id: 100, reason: "other" }]);
    await db.exec("set role authenticated");
    await expect(db.exec("select * from coaching_ops.feedback_reasons")).rejects.toThrow();
    await db.exec("reset role; update coaching_script_ratings set useful = true, reason = null");
    expect((await db.query("select * from coaching_ops.feedback_reasons")).rows).toEqual([]);
  } finally {
    await db.close();
  }
}, 30000);
