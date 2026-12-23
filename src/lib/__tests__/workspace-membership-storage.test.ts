// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

let db: PGlite;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const manager = id(10),
  rep = id(11),
  owner = id(12);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$select current_setting('request.jwt.claim.sub', true)::uuid$$;
    create table auth.users(id uuid primary key);
    create table ai_dashboards(created_at timestamptz);
    create table organizations(id uuid primary key, owner_id uuid, name text);
    create table organization_members(
      id uuid primary key default gen_random_uuid(), organization_id uuid, user_id uuid, role text
    );
    alter table organizations enable row level security;
    alter table organization_members enable row level security;
    create policy members_self_read on organization_members for select using (user_id = auth.uid());
    grant usage on schema auth to authenticated;
    grant select on organizations, organization_members to authenticated;
    insert into organizations values
      ('${id(1)}','${owner}','Cedar'), ('${id(2)}','${owner}','Elm'), ('${id(3)}','${owner}','Oak');
    insert into organization_members(organization_id,user_id,role) values
      ('${id(1)}','${manager}','manager'), ('${id(2)}','${manager}','manager'),
      ('${id(1)}','${rep}','member'), ('${id(2)}','${rep}','member');
  `);
  for (const migration of [
    "20260527000001_fix_organizations_owner_id_and_ai_dashboards_generated_at",
    "20261223000001_workspace_member_labels",
  ]) {
    await db.exec(readFileSync(`supabase/migrations/${migration}.sql`, "utf8"));
  }
  await db.exec("set role authenticated");
}, 30000);

afterAll(async () => db?.close());

it.each([manager, rep])("returns names for exactly the memberships of %s", async (user) => {
  await db.exec(`set request.jwt.claim.sub = '${user}'`);
  const picker = await db.query(`
    select o.name from organization_members m left join organizations o on o.id = m.organization_id
    where m.user_id = auth.uid() order by m.organization_id
  `);
  expect(picker.rows).toEqual([{ name: "Cedar" }, { name: "Elm" }]);
  expect((await db.query("select name from organizations order by id")).rows).toEqual(picker.rows);
});

it("preserves direct owner access independently of memberships", async () => {
  await db.exec(`set request.jwt.claim.sub = '${owner}'`);
  expect((await db.query("select name from organizations")).rows).toHaveLength(3);
});
