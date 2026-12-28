// Offline smoke test. Both providers and all storage are simulated.
// Run from the application root with Node 24 and --experimental-transform-types.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
const org = "00000000-0000-0000-0000-000000000011",
  id = "00000000-0000-0000-0000-000000000012";

const env = {
  BYLDA_COACHING_MODE: "joint-v14",
  BYLDA_TERRA_EVIDENCE_ORG: org,
  SUPABASE_URL: "https://mock.invalid",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  BYLDA_TERRA_FLEX_ORG: org,
  BYLDA_PROGRESSIVE_ORG: org,
  BYLDA_TERRA_FIRST_ORG: org,
  BYLDA_TERRA_FIRST_OFFER: "Payroll and timekeeping software",
  OPENAI_API_KEY: "stub",
};
let handler,
  manager = true,
  allowed = true,
  disputed = false,
  run,
  transcript,
  job;
globalThis.Deno = {
  env: { get: (k) => env[k] },
  serve: (f) => {
    handler = f;
  },
};
const stubUrl = "data:text/javascript,export const createClient=globalThis.stubClient";
registerHooks({
  resolve(spec, context, next) {
    if (spec.startsWith("npm:@supabase/supabase-js")) return { url: stubUrl, shortCircuit: true };
    return next(spec, context);
  },
});
globalThis.stubClient = (_, key) => ({
  auth: { getUser: () => ({ data: { user: { id: "stub" } } }) },
  rpc: (n, args) => {
    if (n === "coaching_rep_history" || n === "coaching_outcome_signal") {
      assert.equal(key, "service");
      assert.equal(args.p_org, org);
      assert.equal(args.p_rep, "00000000-0000-0000-0000-000000000013");
      assert.equal(args.p_call, id);
      if (n === "coaching_rep_history") return { data: history };
      assert.equal(args.p_version, sales.version);
      return { data: outcome };
    }
    if (n === "claim_coaching_canonical") {
      assert.equal(args.p_chunks, 1);
      run = {
        id,
        transcript_id: "t",
        rep_id: "00000000-0000-0000-0000-000000000013",
        organization_id: org,
        source_snapshot: args.p_snapshot,
        coverage: { complete: true },
      };
      return { data: { state: "acquired", chunk: 0, token: "token", jobId: "job" } };
    }
    if (n === "complete_coaching_canonical_chunk") {
      job = { results: [args.p_result] };
      return { data: { state: "completed", runId: id } };
    }
    return { data: n === "coaching_can_view_call" ? allowed : manager };
  },
  from(name) {
    if (["coaching_canonical_jobs", "coaching_canonical_observations"].includes(name))
      assert.equal(key, "anon");
    const data = {
      coaching_script_ratings: null,
      coaching_inference_events: null,
      reps: { playbook_id: "book" },
      coaching_playbooks: [{ id: "book", current_version_id: bookId }],
      coaching_playbook_versions: { content: note },
      coaching_analysis_progress: {
        rep_id: "00000000-0000-0000-0000-000000000013",
        source_snapshot: {
          version: "shared-details-v4",
          request_id: null,
          transcript_text: transcript.transcript_text,
          structured_turns: transcript.structured_turns,
          speaker_segments: null,
        },
        checkpoint: { shared: { brief: brief }, chunks: [{}], totalChunks: 1 },
      },
      coaching_canonical_runs: run,
      coaching_canonical_jobs: job,
      calls: { id, organization_id: org, rep_id: "00000000-0000-0000-0000-000000000013" },
      call_transcripts: transcript,
      sales_context_versions: sales,
      coaching_canonical_observations: [
        {
          anchor: 0,
          behavior_key: "listening",
          observed: false,
          coaching_canonical_disputes: disputed ? [{ status: "open" }] : [],
        },
      ],
    }[name];
    if (data === undefined) throw Error("Unexpected storage " + name);
    const chain = {
      insert() {
        return { error: null };
      },
      select() {
        return chain;
      },
      eq(k, v) {
        if (name === "coaching_canonical_jobs")
          assert.equal(
            v,
            { status: "completed", call_id: id, run_id: id, organization_id: org }[k],
          );
        return chain;
      },
      order() {
        return chain;
      },
      limit() {
        return chain;
      },
      maybeSingle() {
        return chain;
      },
      data,
    };
    return chain;
  },
});

let sales,
  history = [],
  outcome = null,
  bookId = "first",
  note = "Objections: Ask what they compare the price to.";
const brief = { anchors: [0, 1], final: [1], candidates: "" };
const turns = [
  {
    turn_id: 0,
    speaker: "customer",
    text: "I want to compare the price against our current process.",
    start_s: null,
    end_s: null,
  },
  {
    turn_id: 1,
    speaker: "rep",
    text: "Let us discuss everything else first.",
    start_s: null,
    end_s: null,
  },
];
transcript = {
  id: "t",
  structured_turns: turns,
  transcript_text: turns.map((t) => t.text).join(" "),
};
sales = {
  version: 1,
  context: {
    industry: "Software",
    offer: "Payroll",
    buyer: "",
    goal: "",
    enabled: true,
    playbook: "Closing: Stop here.",
    wins: "",
  },
};
const draft = {
  need: "The buyer wants a price comparison.",
  coaching: "Acknowledge the price question first.",
  action: "",
  detail: "",
  proof: [0, 1],
  actionIds: [],
  detailIds: [],
  verified: [],
  scenario: "I want to compare the price against our current process.",
  question: "Which cost matters most?",
  when: "If they mention cost",
  follow: "How do you assess it?",
};
const calls = [];
globalThis.fetch = async (url, opts) => {
  if (url === "https://mock.invalid/rest/v1/coaching_inference_events")
    return new Response(null, { status: 201 });
  assert.equal(url, "https://api.openai.com/v1/responses");
  const spec = JSON.parse(opts.body);
  const name = spec.tools[0].name;
  assert.equal(spec.store, false);
  calls.push({ name, input: spec.input });
  const tailored = {
    question:
      sales.version === 1
        ? "What are you comparing the price against?"
        : "Which part of setup concerns you?",
    when: "If they name a particular cost",
    follow: "What makes that cost the deciding factor?",
  };
  return Response.json({
    status: "completed",
    model: spec.model,
    usage: { input_tokens: 100, output_tokens: 20 },
    output: [
      {
        type: "function_call",
        name,
        arguments: JSON.stringify(name === "coach_exchange" ? draft : tailored),
      },
    ],
  });
};
await import("../supabase/functions/coaching-canonical/index.ts");
const canonical = handler;
await import("../supabase/functions/coaching-practice/index.ts");
const request = async (fn = handler) =>
  (
    await fn(
      new Request("https://mock.invalid", {
        method: "POST",
        headers: { Authorization: fn === canonical ? "Bearer service" : "Bearer test" },
        body: JSON.stringify({ call_id: id, run_id: id, action: "read" }),
      }),
    )
  ).json();

const analyze = async () => {
  const state = await request(canonical);
  assert.equal(state.state, "completed", state.error);
  const response = await request();
  assert(response.shared);
  assert(!JSON.stringify(job).includes(note) || !note);
  return response.practice;
};
// Body flags never enable the test writer. Even a worker on the default
// path preserves all reviewed wording, including the conditional answer.
const reviewed = await analyze();
assert.equal(run.source_snapshot.practice_writer, "off");
assert(run.source_snapshot.joint_prompt_revision);
assert.equal(reviewed.method.tailored, false);
for (const key of ["scenario", "question", "when", "follow"])
  assert.equal(reviewed[key], draft[key]);
assert.deepEqual(
  calls.map((c) => c.name),
  ["coach_exchange"],
);
assert.deepEqual((await request()).practice, reviewed);
assert.equal(calls.length, 1);
calls.length = 0;
env.BYLDA_PRACTICE_WRITER_TEST_ORG = org;
const first = await analyze();
assert.equal(run.source_snapshot.practice_writer, "local-test-v1");
assert.equal(first.method.id, "budget");
assert(first.method.tailored);
assert(!calls[0].input.includes("compare the price to."));
assert(JSON.parse(calls[1].input).teamPreference.includes("compare the price to."));
assert(!calls[1].input.includes("Stop here"));
delete env.BYLDA_PRACTICE_WRITER_TEST_ORG;
const stale = await request();
assert.equal(stale.state, "withheld");
assert.deepEqual(stale.finding, first.finding);
assert.equal(calls.length, 2);
env.BYLDA_PRACTICE_WRITER_TEST_ORG = org;
bookId = "second";
assert.equal((await request()).state, "unavailable");
note = "Objections: Explore the impact of setup costs.";
const second = await analyze();
assert(JSON.parse(calls.at(-1).input).teamPreference.includes("setup costs"));
assert.deepEqual(first.finding, second.finding);
sales.version = 2;
sales.context.offer = "Managed implementation";
assert.equal((await request()).state, "unavailable");
const revised = await analyze();
assert.notEqual(first.question, revised.question);
assert.deepEqual(first.finding, revised.finding);
assert.equal(JSON.parse(calls.at(-1).input).offer, sales.context.offer);
bookId = "third";
note = "Closing: Confirm the next action.";
outcome = { skill: "listening", wins: 17, total: 20, comparisonWins: 7, comparisonTotal: 22 };
const learned = await analyze();
assert.equal(learned.method.id, "reflect");
history = [1, 2, 3].map((position) => ({
  position,
  skill: "discovery",
  missed: 1,
  opportunities: 2,
}));
const personal = await analyze();
assert.equal(personal.method.id, "workflow");
assert(!calls.some((c) => /comparisonWins|opportunities|missed/.test(c.input)));
assert.deepEqual(first.finding, personal.finding);
disputed = true;
assert.equal((await request()).state, "unavailable");
disputed = false;
allowed = false;
assert.equal((await request()).state, "unavailable");
console.log(
  "Passed saved version, assignment, practice, CRM, rep history, disputes and access checks.",
);
