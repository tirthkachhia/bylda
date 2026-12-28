// node --experimental-transform-types scripts/onboarding-smoke.mjs
// Exercise the production handler with an in-memory, filter-aware Supabase double.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const owner = "user-1";
const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const member = (organization_id, role = "owner", user_id = owner) => ({
  organization_id,
  role,
  user_id,
});
let handler, state;
globalThis.Deno = {
  env: { get: () => "stub" },
  serve: (callback) => {
    handler = callback;
  },
};
globalThis.fetch = async () => {
  state.dashboards++;
  return new Response("{}");
};
globalThis.fakeClient = () => ({
  auth: { getUser: async () => ({ data: { user: { id: owner } } }) },
  rpc(name, args) {
    assert.equal(name, "provision_workspace_tx");
    assert.equal(args.p_owner_id, owner);
    state.provisioned.push(args.p_organization_id);
    return { data: state.incomplete ? null : { workspace_id: "workspace", mission_id: "mission" } };
  },
  from(table) {
    const filters = {};
    let write;
    const query = {
      eq(k, v) {
        filters[k] = v;
        return query;
      },
      select() {
        return query;
      },
      update(value) {
        write = ["update", value];
        return query;
      },
      insert(value) {
        write = ["insert", value];
        return query;
      },
      upsert(value) {
        write = ["upsert", value];
        return query;
      },
      limit() {
        return query;
      },
      single() {
        return query;
      },
      maybeSingle() {
        return query;
      },
      then(done) {
        if (write) state.writes.push([table, ...write, filters]);
        if (table === "organization_members" && !write) {
          if (state.readError) return done({ error: { message: "unavailable" } });
          return done({
            data: state.members.filter((row) =>
              Object.entries(filters).every(([key, val]) => row[key] === val),
            ),
          });
        }
        if (table === "organizations" && write[0] === "update") {
          assert.deepEqual(filters, { id: second, owner_id: owner });
          return done({ data: state.revoked ? null : { id: second } });
        }
        if (table === "profiles") {
          assert.deepEqual(filters, { id: owner });
          return done({ data: state.noProfile ? null : { id: owner } });
        }
        return done({ data: { id: first } });
      },
    };
    return query;
  },
});
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith("npm:@supabase/supabase-js")) {
      return {
        url: "data:text/javascript,export const createClient=globalThis.fakeClient",
        shortCircuit: true,
      };
    }
    return next(spec, ctx);
  },
});
await import("../supabase/functions/complete-onboarding/index.ts");
const two = [member(first, "member"), member(second)];
for (const [name, status, members, selection, extra] of [
  ["malformed body", 400, [], null, { malformed: true }],
  ["invalid workspace", 400, [], "unknown"],
  ["wrong account", 403, [member(second, "owner", "other")], second],
  ["unavailable membership", 503, [], second, { readError: true }],
  ["non-owner", 403, two, first],
  ["ambiguous legacy selection", 409, two],
  ["ownership changed", 403, two, second, { revoked: true }],
  ["missing provision receipt", 500, two, second, { incomplete: true }],
  ["profile write unconfirmed", 500, two, second, { noProfile: true }],
  ["owner of selected workspace", 200, two, second],
  ["legacy single owner", 200, [member(second)]],
  ["new owner", 200, []],
]) {
  state = { members, ...extra, dashboards: 0, writes: [], provisioned: [] };
  const body = { organization_id: selection, mode: "operate", answers: { business_name: "Test" } };
  const response = await handler(
    new Request("https://example.invalid", {
      method: "POST",
      headers: { Authorization: "Bearer stub" },
      body: JSON.stringify(state.malformed ? null : body),
    }),
  );
  assert.equal(response.status, status, name);
  assert.equal(state.dashboards, status === 200 ? 1 : 0, name);
  if (status === 200) {
    const id = members.length ? second : first;
    assert.equal((await response.json()).organization_id, id);
    assert.deepEqual(state.provisioned, [id]);
    if (!members.length)
      assert.deepEqual(state.writes[1].slice(0, 3), [
        "organization_members",
        "insert",
        member(first),
      ]);
  } else if (status !== 500) {
    assert.equal(state.writes.length, state.revoked ? 1 : 0, name);
    assert.deepEqual(state.provisioned, []);
  } else if (state.incomplete) {
    assert.ok(!state.writes.some(([table]) => table === "profiles"));
  }
  console.log("PASS", name);
}
