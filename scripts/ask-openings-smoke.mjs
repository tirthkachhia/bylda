// Node 24 with --experimental-transform-types. No network or production credentials.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const uuid = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const org = uuid(1),
  ben = uuid(2),
  other = uuid(3);
let handler,
  archiveReads = 0,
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
    if (spec.endsWith("/pal/index.ts") && ctx.parentURL?.endsWith("/coaching-ask/index.ts"))
      return {
        url: "data:text/javascript,export const callPAL=(r)=>globalThis.mockAskModel(r),buildUsageRows=()=>({creditRow:{}})",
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
    if (name === "coaching_ask_matches") {
      assert.equal(params.p_org, org);
      assert.equal(params.p_rep, other);
      assert(params.p_terms.includes("payroll"));
      archiveReads++;
      return { data: [{ run_kind: "behavior", run_id: uuid(1129) }] };
    }
    if (name === "coaching_sales_evidence") {
      assert.equal(params.p_org, org);
      assert.equal(params.p_call, uuid(10));
      return {
        data: {
          rows: [
            {
              id: uuid(10),
              assigned: true,
              timed: true,
              excluded: false,
              at: "2026-12-01T00:00:00Z",
              provider: "salesforce",
              sale: "won",
              updated: "2026-12-02T00:00:00Z",
              meeting: "held",
            },
          ],
        },
      };
    }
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
        if (table === "credit_ledger") return { error: null };
        assert.equal(table, "coaching_ask_history");
        if (failedSave) return { error: true };
        history.unshift(entry);
        return { error: null };
      },
      then(resolve) {
        assert.equal(filters.organization_id, org);
        if (table === "coaching_ask_history")
          return resolve({
            data: history
              .filter(
                (h) =>
                  h.scope_key === filters.scope_key &&
                  h.user_id === filters.user_id &&
                  (!filters.id || filters.id === h.id),
              )
              .slice(0, limit),
          });
        assert.ok(["coaching_analysis_runs", "coaching_canonical_runs"].includes(table));
        read++;
        if (filters.id?.includes(uuid(1129))) {
          assert.equal(filters.rep_id, other);
          archiveReads++;
        }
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
async function ask(
  question = exact,
  rep_id,
  scope = { kind: "workspace" },
  expected = 200,
  thread_id,
  parent_id,
) {
  const response = await handler(
    new Request("https://example.invalid", {
      method: "POST",
      body: JSON.stringify({ organization_id: org, scope, question, rep_id, thread_id, parent_id }),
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
const chatA = uuid(201),
  chatB = uuid(202);
const first = await ask(exact, undefined, undefined, 200, chatA);
assert.equal(history[0].scope_key, "workspace:::thread:" + chatA);
assert.equal(history[0].id, first.history_id);
assert.equal(
  (await ask("How did he open his calls?", undefined, undefined, 200, chatB)).reason,
  "rep_scope",
);
await ask(exact, undefined, undefined, 409, chatB, first.history_id);
await ask(exact, undefined, { kind: "calls" }, 409, chatA, first.history_id);
await ask(exact, undefined, undefined, 400, "invalid");
const again = await ask(
  "How did he open his calls?",
  undefined,
  undefined,
  200,
  chatA,
  first.history_id,
);
assert.deepEqual(again.citations, first.citations);
const third = await ask(
  "How did he greet his customers?",
  undefined,
  undefined,
  200,
  chatA,
  again.history_id,
);
assert.deepEqual(third.citations, first.citations);
assert.equal(
  (await ask("Did this close?", undefined, undefined, 200, chatA, third.history_id)).reason,
  "sales_call",
);
const oneCall = uuid(222);
history.unshift({
  ...history.find((h) => h.id === first.history_id),
  id: uuid(223),
  scope_key: "workspace:::thread:" + oneCall,
  call_ids: [uuid(10)],
  citations: [first.citations[0]],
});
assert.match(
  (await ask("Did this close?", undefined, undefined, 200, oneCall, uuid(223))).answer,
  /Won/,
);
async function branch(thread_id, branch_from, status, extra = {}) {
  const response = await handler(
    new Request("https://example.invalid", {
      method: "POST",
      body: JSON.stringify({
        organization_id: org,
        scope: { kind: "workspace" },
        thread_id,
        branch_from,
        ...extra,
      }),
    }),
  );
  assert.equal(response.status, status);
  return response.json();
}
await branch(chatB, first.history_id, 409);
await branch(chatA, first.history_id, 409, { scope: { kind: "calls" } });
await branch(chatA, first.history_id, 400, { question: "injected" });
const fork = await branch(chatA, first.history_id, 200);
assert.ok(fork.thread_id && fork.thread_id !== chatA);
assert.equal(history[0].scope_key, "workspace:::thread:" + fork.thread_id);
assert.deepEqual(history[0].citations, first.citations);
assert.equal(history[0].snapshot.branched, true);
const branched = await ask(
  "How did he open his calls?",
  undefined,
  undefined,
  200,
  fork.thread_id,
  history[0].id,
);
assert.deepEqual(branched.citations, first.citations);
assert.equal(history.filter((h) => h.scope_key === "workspace:::thread:" + chatA).length, 4);
const sales = await ask("Did this close?", undefined, { kind: "call", id: uuid(10) }, 200, chatB);
assert.match(sales.answer, /Won/);
assert.deepEqual(sales.models, []);
assert.deepEqual(history[0].call_ids, [uuid(10)]);
assert.equal(history[0].snapshot.salesSources[0].call, uuid(10));
assert.equal(history[0].scope_key, "call:" + uuid(10) + "::thread:" + chatB);
await branch(chatB, sales.history_id, 409, { scope: { kind: "call", id: uuid(10) } });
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
const old = await ask("What was the exact payroll commission?", other, { kind: "calls" });
assert.equal(old.reason, "compensation_unavailable");
assert.equal(archiveReads, 2);
failedSave = true;
await ask(exact, undefined, undefined, 503);
console.log(
  "Passed multi-call, pagination, selection, personal, membership, history and storage checks.",
);

// A bad second claim cannot suppress a separately verified observation.
// Exercise the real handler, including its history and citation projection.
failedSave = false;
let attempts = 0;
const discovery = "What discovery questions did the rep ask?";
const line = "What do you use for payroll?";
rows.unshift(run(91, ben, line));
globalThis.mockAskModel = async (req) => {
  attempts++;
  const input = JSON.parse(req.userPrompt);
  assert.equal(input.question, discovery);
  const source = input.sources.find((s) => s.text === line);
  assert(source);
  if (attempts === 1)
    return {
      model: "fixture",
      toolResult: {
        segments: [
          { text: "The rep asked what the buyer uses for payroll.", source_ids: [source.id] },
          {
            text: "The buyer approved the budget.",
            source_ids: [input.sources.find((s) => s.id !== source.id).id],
          },
        ],
      },
    };
  assert(req.tool.parameters.properties.reviews.items.required.includes("standalone_example"));
  return {
    model: "fixture",
    toolResult: {
      reviews: [
        {
          claim_id: "answer-0",
          verdict: "supported",
          standalone_example: true,
          quotes: [{ turn_id: source.turn_id, quote: line }],
        },
        { claim_id: "answer-1", verdict: "insufficient", standalone_example: false, quotes: [] },
      ],
    },
  };
};
const partial = await ask(discovery, undefined, { kind: "call", id: uuid(91) });
assert.equal(attempts, 2);
assert.match(partial.answer, /asked what the buyer uses for payroll/);
assert.doesNotMatch(partial.answer, /budget/);
assert.equal(partial.citations.length, 1);
assert.equal(partial.citations[0].text, line);
assert.deepEqual(history[0].citations, partial.citations);
assert.equal(history[0].answer, partial.answer);
console.log("Passed partial evidence and history checks.");
