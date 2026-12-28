// Node 24 with --experimental-transform-types. No network or production credentials.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const uuid = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const org = uuid(1),
  ben = uuid(2),
  other = uuid(3);
let handler,
  allowed = true,
  verified = true,
  history = [],
  extra = [],
  read = 0,
  failedSave = false;
const config = {
  SUPABASE_URL: "https://example.invalid",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
};
globalThis.Deno = { env: { get: (k) => config[k] }, serve: (f) => (handler = f) };
globalThis.fetch = async () => assert.fail("No model or other network calls expected");
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith("npm:@supabase/supabase-js"))
      return {
        url: "data:text/javascript,export const createClient=globalThis.fakeClient",
        shortCircuit: true,
      };
    return next(spec, ctx);
  },
});
const openings = [
  "Hello, this is Ben. How can I help?",
  "Good morning, Ben speaking.",
  "Thanks for calling. How can I help?",
];
const run = (id, rep_id, line) => ({
  id: uuid(id + 1000),
  rep_id,
  call_id: uuid(id),
  started_at: "2026-11-01T12:00:00Z",
  organization_id: org,
  source_snapshot: {
    transcript_text: [
      "Buyer: Hello?",
      "Rep: " + line,
      ...Array(15).fill("Buyer: Closing chatter"),
    ].join("\n"),
  },
});
const rows = [
  ...Array.from({ length: 30 }, (_, i) => run(100 + i, other, "This is another rep.")),
  ...openings.map((text, i) => run(10 + i, ben, text)),
  run(10, ben, "Repeated analysis"),
  { ...run(16, ben, "Unknown"), source_snapshot: { transcript_text: "Unknown: Hi there" } },
];
globalThis.fakeClient = (_, key) => ({
  auth: { getUser: async () => ({ data: { user: { id: uuid(6) } } }) },
  rpc: async (name, params) => {
    assert.equal(key, "anon");
    if (name === "coaching_session_verified") return { data: verified };
    if (name === "coaching_can_view_rep") return { data: allowed && params.org === org };
    assert.equal(name, "coaching_can_view_call");
    return { data: allowed };
  },
  from(table) {
    const filters = {};
    let limit = Infinity;
    const q = {
      select() {
        assert.equal(key, "anon");
        return q;
      },
      order() {
        return q;
      },
      eq(k, v) {
        filters[k] = v;
        return q;
      },
      in(k, v) {
        filters[k] = v;
        return q;
      },
      limit(n) {
        limit = n;
        return q;
      },
      async range(a, b) {
        assert.equal(table, "reps");
        assert.equal(filters.organization_id, org);
        assert.equal(filters.status, "active");
        return {
          data: [{ id: ben, name: "Ben Carter" }, { id: other, name: "David" }, ...extra].slice(
            a,
            b + 1,
          ),
        };
      },
      async maybeSingle() {
        if (table === "organization_members") return { data: { role: "manager" } };
        assert.equal(table, "reps");
        assert.equal(filters.user_id, uuid(6));
        return { data: { id: ben, name: "Ben Carter" } };
      },
      async insert(entry) {
        assert.equal(key, "service");
        assert.equal(table, "coaching_ask_history");
        if (failedSave) return { error: true };
        history.unshift(entry);
        return { error: null };
      },
      then(resolve) {
        assert.equal(filters.organization_id, org);
        if (table === "coaching_ask_history")
          return resolve({ data: history.filter((h) => h.scope_key === filters.scope_key) });
        assert.ok(["coaching_analysis_runs", "coaching_canonical_runs"].includes(table));
        read++;
        const all =
          table === "coaching_analysis_runs"
            ? rows
            : [
                {
                  ...run(12, ben, "Duplicate retained version"),
                  id: uuid(77),
                  source_snapshot: {
                    resolved_turns: [
                      { speaker: "rep", text: "Hello, earlier version", start_s: 1, turn_id: 0 },
                    ],
                  },
                },
              ];
        resolve({
          data: all
            .filter((r) =>
              Object.entries(filters).every(([k, v]) =>
                Array.isArray(v) ? v.includes(r[k]) : v === r[k],
              ),
            )
            .slice(0, limit),
        });
      },
    };
    return q;
  },
});
await import("../supabase/functions/coaching-ask/index.ts");
const exact = "how did ben answer his calls";
async function ask(question = exact, rep_id, scope = { kind: "workspace" }, expected = 200) {
  const response = await handler(
    new Request("https://example.invalid", {
      method: "POST",
      body: JSON.stringify({ organization_id: org, scope, question, rep_id }),
    }),
  );
  assert.equal(response.status, expected);
  return response.json();
}
assert.equal((await ask("How did he open his calls?")).reason, "rep_scope");
assert.equal(read, 0);
const result = await ask();
assert.equal(result.citations.length, 3);
assert.match(result.answer, /2 introductions by name and 2 offers to help/);
assert.equal(history[0].scope_key, "workspace::");
assert.deepEqual(history[0].call_ids, [uuid(10), uuid(11), uuid(12)]);
assert.equal(history[0].answer, result.answer);
assert.deepEqual(
  result.citations.map((c) => c.text),
  openings,
);
assert.deepEqual(result.models, []);
assert(result.citations.every((c) => c.turn_id === 1 && c.speaker === "rep"));
assert(!result.answer.includes("another rep"));
console.log(JSON.stringify(result));
rows.unshift(run(90, ben, "New call since the previous question."));
const follow = await ask("How did he greet his customers?");
assert.deepEqual(follow.citations, result.citations);
rows.shift();
const originalReads = read;
assert.equal((await ask(exact, other, { kind: "calls" })).reason, "rep_scope");
assert.equal((await ask("How did Devon answer his calls?")).reason, "rep_scope");
extra = [
  ...Array.from({ length: 500 }, (_, i) => ({ id: uuid(i + 2000), name: "Another" })),
  { id: uuid(5), name: "Ben George" },
];
assert.match((await ask()).answer, /full name/);
assert.equal(read, originalReads);
assert.equal((await ask(exact, ben, { kind: "calls" })).citations.length, 3);
assert.equal((await ask("How did Ben Carter open his calls?")).citations.length, 3);
extra = [];
assert.equal((await ask("How did I open my calls?")).citations.length, 3);
const single = await ask(exact, undefined, { kind: "call", id: uuid(10) });
assert.equal(single.citations.length, 1);
assert.equal(single.snapshot.id, uuid(10));
assert.equal(
  (await ask(exact, undefined, { kind: "call", id: uuid(16) })).reason,
  "missing_opening",
);
allowed = false;
const before = read;
assert.equal((await ask()).reason, "rep_scope");
assert.equal(read, before);
allowed = true;
verified = false;
await ask(exact, undefined, undefined, 403);
assert.equal(read, before);
verified = true;
failedSave = true;
await ask(exact, undefined, undefined, 503);
console.log(
  "Passed multi-call, pagination, selection, personal, membership, history and storage checks.",
);
