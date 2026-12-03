/** Local UI acceptance with synthetic API responses. Never authenticates against a real service. */
const fs = require("node:fs"),
  path = require("node:path");
const { chromium, expect } = require(
  require.resolve("@playwright/test", { paths: [process.env.BYLDA_QA_TOOLS || process.cwd()] }),
);
const base = process.env.BYLDA_QA_URL || "http://127.0.0.1:3011";
if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname))
  throw new Error("UI fixtures are restricted to a local server.");
const output =
  process.env.BYLDA_QA_OUTPUT || path.join(process.env.TEMP || "/tmp", "bylda-pr11-ui-results");
fs.mkdirSync(output, { recursive: true });
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const org = id(1),
  manager = id(2),
  agent = id(3),
  peer = id(4),
  rep = id(10),
  peerRep = id(11),
  reportId = id(40),
  definition = id(50);
const now = new Date().toISOString(),
  earlier = new Date(Date.now() - 7 * 86400000).toISOString();
const source = {
  turn_id: 1,
  speaker: "rep",
  text: "What would help make that clearer?",
  start_s: 12,
  end_s: 16,
};
const assessment = {
  family: "objection_resolution",
  stage: "discovery",
  opportunity: "eligible",
  result: "concern",
  confidence: "high",
  rep_behavior: "Clarify the buyer’s concern before responding.",
  buyer_reaction: "The buyer asked for more detail.",
  interpretation: "The buyer’s original concern remained unresolved in this exchange.",
  limitations: ["One source observation."],
  resolution: "unresolved",
  observed_progression: "Concern remained",
  alternative_explanation: "Further context may help.",
  coaching_action: "Ask one clarifying question.",
};
const calls = [0, 1, 2, 3].map((n) => ({
  id: id(20 + n),
  organization_id: org,
  rep_id: n === 3 ? peerRep : rep,
  user_id: agent,
  contact_id: id(60 + n),
  lead_id: null,
  provider: "upload",
  direction: "outbound",
  status: "completed",
  duration: 240 + n,
  disposition: n === 1 ? "follow_up" : "completed",
  created_at: now,
  started_at: now,
  metadata: { coaching_stage: "analyzed" },
  recording_url: null,
}));
const runs = calls.map((c, n) => ({
  id: id(100 + n),
  organization_id: org,
  call_id: c.id,
  rep_id: c.rep_id,
  call_occurred_at: now,
  started_at: now,
  prompt_version: "fixture-v1",
  taxonomy_version: "fixture-v1",
  models: ["fixture-model"],
  analysis: {
    coverage: { complete: true },
    context: {
      objective: "Discovery",
      constraints: "Consented local QA",
      starting_state: "Question",
    },
    events: [],
  },
}));
const events = calls.map((c, n) => ({
  id: id(200 + n),
  organization_id: org,
  run_id: runs[n].id,
  call_id: c.id,
  rep_id: c.rep_id,
  family: "objection_resolution",
  opportunity: "eligible",
  result: n === 1 ? "strength" : "concern",
  assessment: { ...assessment, result: n === 1 ? "strength" : "concern" },
  evidence: {
    context: [],
    rep: [source],
    buyer: [
      {
        ...source,
        speaker: "customer",
        turn_id: 2,
        text: "I need a little more detail.",
        start_s: 17,
        end_s: 20,
      },
    ],
  },
}));
const report = {
  id: reportId,
  organization_id: org,
  rep_id: rep,
  status: "completed",
  trigger: "manual",
  period_start: earlier.slice(0, 10),
  period_end: now.slice(0, 10),
  window_start: earlier,
  window_end: now,
  publication_version: 1,
  publication_cadence: "weekly",
  time_zone: "UTC",
  call_count: 3,
  created_at: now,
  completed_at: now,
  error_message: null,
  report: {
    headline: "A source-backed weekly coaching focus",
    patterns: [
      {
        title: "Clarification in the observed exchange",
        what_happened: assessment.interpretation,
        say_instead: assessment.coaching_action,
        cited: [
          {
            call_id: calls[0].id,
            exchange_index: -1,
            at: "00:12",
            start_s: 12,
            rep_text: source.text,
            customer_text: "I need a little more detail.",
            behavior_source: { run_id: runs[0].id, turn_id: 1, event_id: events[0].id },
          },
        ],
      },
    ],
    strength: null,
    drill: { focus: "Clarify the concern", line_to_practice: source.text },
    since_last: null,
    strip: [],
  },
};
const sample = {
  observed: 3,
  eligible: 6,
  calls: 3,
  eventIds: events.slice(0, 3).map((e) => e.id),
  rateAvailable: true,
  contextKeys: ["fixture"],
  period: { start: earlier, end: now, label: "Source period" },
  limitation: "Selected model-extracted events, not exhaustive exposure.",
};
function tables(role) {
  return {
    profiles: [
      {
        id: role === "manager" ? manager : agent,
        email: "qa@example.invalid",
        full_name: "Local UI reviewer",
        onboarding_complete: true,
      },
    ],
    organization_members: [
      {
        organization_id: org,
        user_id: role === "manager" ? manager : agent,
        role: role === "manager" ? "owner" : "member",
        organizations: { id: org, name: "Local acceptance workspace", owner_id: manager },
      },
    ],
    reps: [
      { id: rep, organization_id: org, name: "Avery Chen", user_id: agent, status: "active" },
      { id: peerRep, organization_id: org, name: "Casey Park", user_id: peer, status: "active" },
    ],
    calls: role === "manager" ? calls : calls.filter((c) => c.rep_id === rep),
    contacts: calls.map((c, n) => ({
      id: c.contact_id,
      org_id: org,
      first_name: ["Atlas", "Beacon", "Cedar", "Delta"][n],
      last_name: "Buyer",
      company: ["Atlas QA", "Beacon QA", "Cedar QA", "Delta QA"][n],
    })),
    leads: [],
    call_transcripts: calls.map((c) => ({
      call_id: c.id,
      organization_id: org,
      transcript_text: "Synthetic local QA transcript.",
      speaker_segments: [],
    })),
    call_insights: calls.map((c) => ({
      id: id(300 + calls.indexOf(c)),
      call_id: c.id,
      organization_id: org,
      summary: "The buyer asked for detail before the next step.",
      vertical_insights: { behavior_analysis: { run_id: runs.find((r) => r.call_id === c.id).id } },
    })),
    coaching_analysis_runs: role === "manager" ? runs : runs.filter((r) => r.rep_id === rep),
    coaching_behavior_events: role === "manager" ? events : events.filter((e) => e.rep_id === rep),
    coaching_behavior_feedback: [],
    coaching_behavior_disputes: [],
    coaching_reports: [report],
    coaching_workspace_preferences: [
      {
        time_zone: "UTC",
        history_days: 60,
        confidence_floor: "medium",
        week_starts_on: 1,
        analysis_language: "English",
      },
    ],
    coaching_behavior_definitions: [
      {
        id: definition,
        organization_id: org,
        behavior_key: "clarification",
        label: "Clarification",
        version: 1,
        definition: "Approved fixture mapping",
        source_family: "objection_resolution",
        source_stages: ["discovery"],
        minimum_events: 5,
        minimum_calls: 3,
      },
    ],
    coaching_behavior_monitors: [],
    coaching_teams: [],
    coaching_ask_history: [],
    coaching_invitations: [],
    notifications: [],
    playbooks: [],
  };
}
async function session(browser, role) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  const user = {
    id: role === "manager" ? manager : agent,
    email: "qa@example.invalid",
    aud: "authenticated",
    role: "authenticated",
    factors: [],
    app_metadata: {},
    user_metadata: {},
    created_at: now,
  };
  const token = [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
    Buffer.from(
      JSON.stringify({
        sub: user.id,
        role: "authenticated",
        aal: "aal1",
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000),
        amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }],
      }),
    ).toString("base64url"),
    "local-fixture-signature",
  ].join(".");
  await context.addInitScript(
    ({ user, token, role }) => {
      localStorage.setItem(
        "sb-127-auth-token",
        JSON.stringify({
          access_token: token,
          refresh_token: "local-fixture",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user,
        }),
      );
      sessionStorage.setItem(
        `bylda:workspace-view:${user.id}`,
        role === "manager" ? "manager" : "agent",
      );
    },
    { user, token, role },
  );
  const requests = [],
    unknown = [];
  await context.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.origin === new URL(base).origin) return route.continue();
    if (u.origin !== "http://127.0.0.1:54321") return route.abort();
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-expose-headers": "content-range",
      "content-type": "application/json",
    };
    const respond = (data, status = 200, extra = {}) =>
      route.fulfill({
        status,
        headers: { ...headers, ...extra },
        body: req.method() === "HEAD" ? "" : JSON.stringify(data),
      });
    if (req.method() === "OPTIONS") return respond({});
    requests.push({ path: u.pathname, search: u.search, body: req.postData() });
    if (u.pathname === "/auth/v1/user") return respond(user);
    if (u.pathname.includes("/rpc/")) {
      const name = u.pathname.split("/").at(-1);
      if (name === "coaching_behavior_landscape")
        return respond([
          {
            behavior: "clarification",
            label: "Clarification",
            definitionId: definition,
            definitionVersion: 1,
            current: sample,
            previous: { ...sample, observed: 2 },
            comparable: true,
            limitation: sample.limitation,
          },
        ]);
      if (name === "list_coaching_objectives")
        return respond([
          {
            id: id(400),
            version: 1,
            title: "Clarify before answering",
            definitionId: definition,
            behavior: "clarification",
            participantIds: [rep],
            baseline: sample,
            followUp: null,
            scope: role === "manager" ? "authorized_cohort" : "personal_projection",
            canManage: role === "manager",
            acknowledged: false,
            activeWindowEnd: now,
            status: "assigned",
            targetEligible: 20,
            history: [{ status: "assigned", at: now }],
            result: null,
          },
        ]);
      if (name === "list_coaching_knowledge")
        return respond([
          {
            id: id(500),
            title: "A reviewed clarification example",
            guidance: "Ask what remains unclear before responding.",
            version: 1,
            currentVersion: 1,
            status: "reviewed",
            visibility: "organization",
            evidenceIds: [],
            limitations: [],
            canEdit: false,
            canReview: false,
            history: [],
          },
        ]);
      if (name === "list_coaching_team_publications") return respond([]);
      if (name === "coaching_search_calls") {
        const body = req.postDataJSON();
        return respond(
          tables(role).calls.filter((c) =>
            body.p_query.toLowerCase().includes("atlas") ? c.id === calls[0].id : true,
          ),
          200,
          { "content-range": "0-0/1" },
        );
      }
      unknown.push(u.pathname);
      return respond([]);
    }
    const name = u.pathname.split("/").at(-1),
      data = tables(role)[name];
    if (!data) {
      unknown.push(u.pathname);
      return respond([]);
    }
    let rows = data.filter((row) =>
      [...u.searchParams].every(
        ([key, value]) => !value.startsWith("eq.") || row[key] === value.slice(3),
      ),
    );
    const total = rows.length,
      offset = Number(u.searchParams.get("offset") || 0),
      limit = Number(u.searchParams.get("limit") || rows.length);
    rows = rows.slice(offset, offset + limit);
    return respond(
      req.headers().accept?.includes("vnd.pgrst.object") ? (rows[0] ?? null) : rows,
      200,
      { "content-range": `0-${Math.max(0, rows.length - 1)}/${total}` },
    );
  });
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  return { context, page, errors, requests, unknown };
}
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.BYLDA_CHROMIUM || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  });
  const results = [];
  async function check(name, fn) {
    try {
      await fn();
      results.push({ name, passed: true });
    } catch (e) {
      results.push({ name, passed: false, error: e.message });
    }
    console.log(JSON.stringify(results.at(-1)));
  }
  const managerSession = await session(browser, "manager"),
    { page } = managerSession;
  const visit = async (area = "home", extra = "") => {
    await page.goto(`${base}/app/v2?area=${area}${extra}`);
    await expect(page.locator('.b2-root[data-mode="live"]')).toBeVisible();
  };
  await check("Default /app opens PR #11 home layout with live data", async () => {
    await page.goto(`${base}/app`);
    await expect(page.locator(".b2-home-intro")).toBeVisible();
    await expect(page.locator(".b2-home-main .b2-landscape")).toBeVisible();
    await expect(page.getByRole("button", { name: "Avery Chen", exact: true })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Primary destinations" }).getByRole("button"),
    ).toHaveCount(4);
    await expect(page.getByText("Illustrative demo · no backend writes")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: assessment.rep_behavior, exact: true }).first(),
    ).toBeVisible();
    await page.screenshot({ path: path.join(output, "manager-home.png") });
  });
  await check(
    "Call library retains inspector, real search, filters, density and source navigation",
    async () => {
      await visit("calls");
      await expect(page.locator(".b2-calls-layout .b2-inspector")).toBeVisible();
      await expect(page.getByRole("button", { name: "Atlas QA", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Beacon QA", exact: true }).click();
      await expect(page.locator("aside h1")).toHaveText("Beacon QA");
      await page.getByRole("button", { name: "More filters", exact: true }).click();
      await page.getByLabel("Density", { exact: true }).selectOption("Technical");
      await expect(page.getByRole("columnheader", { name: "Source ID / status" })).toBeVisible();
      await page.getByRole("searchbox").fill("Atlas");
      await expect(page.getByRole("button", { name: "Atlas QA", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Beacon QA", exact: true })).toHaveCount(0);
      await page.screenshot({ path: path.join(output, "calls.png") });
    },
  );
  await check(
    "Call review keeps secure source functions within the redesigned presentation",
    async () => {
      await visit("calls");
      await page.getByRole("button", { name: "Open conversation", exact: true }).click();
      await expect(page.locator(".b2-call-review")).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Call review sections" })).toBeVisible();
      await page.getByRole("button", { name: "Transcript", exact: true }).click();
      await expect(page.getByRole("region", { name: "Call transcript" })).toBeVisible();
      await page.screenshot({ path: path.join(output, "call-review.png") });
    },
  );
  await check("Live report archive reuses PR #11 publication rows and saved reader", async () => {
    await visit("reports");
    await expect(page.locator(".b2-archive-row .b2-document-thumbnail")).toBeVisible();
    await page.getByRole("button", { name: "Read saved publication", exact: false }).click();
    await expect(page.locator(".b2-report-layout .b2-publication")).toBeVisible();
    await expect(page.locator(".b2-publication-headline")).toHaveText(report.report.headline);
    await expect(page.getByRole("navigation", { name: "Report contents" })).toBeVisible();
    await page.screenshot({ path: path.join(output, "report-reader.png") });
  });
  await check("People and knowledge retain designed inspector compositions", async () => {
    await visit("people");
    await expect(page.locator(".b2-people-layout .b2-inspector")).toBeVisible();
    await visit("knowledge");
    await expect(page.locator(".b2-intelligence-layout .b2-inspector")).toBeVisible();
    await expect(page.locator("aside")).toContainText("Ask what remains unclear");
  });
  await check("Objective measurements and reviewed actions remain reachable", async () => {
    await visit("development");
    await expect(page.locator(".b2-measurements")).toBeVisible();
    await expect(page.getByRole("button", { name: "Move to observing" })).toHaveCount(0);
    await page.getByRole("button", { name: "Plan an objective" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
  await check("Manager layouts remain inside the mobile viewport", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const area of [
      "home",
      "calls",
      "intelligence",
      "people",
      "knowledge",
      "reports",
      "development",
    ]) {
      await visit(area);
      await page.locator(".b2-surface").waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
    await visit("home");
    await expect(
      page.getByRole("heading", { name: assessment.rep_behavior, exact: true }).first(),
    ).toBeVisible();
    await page.screenshot({ path: path.join(output, "home-mobile.png") });
  });
  const personal = await session(browser, "representative");
  await check("Representative gets PR #11 personal home with their authorized data", async () => {
    await personal.page.goto(`${base}/app/v2`);
    await expect(personal.page.locator(".b2-personal-home")).toBeVisible();
    await expect(
      personal.page.getByRole("heading", { name: "Your behavioral profile" }),
    ).toBeVisible();
    await expect(personal.page.getByText("Casey Park")).toHaveCount(0);
    await expect(
      personal.page.getByRole("heading", { name: assessment.rep_behavior, exact: true }).first(),
    ).toBeVisible();
    await personal.page.screenshot({ path: path.join(output, "personal-home.png") });
  });
  await check("No runtime errors or unexpected backend requests", async () => {
    expect(managerSession.errors).toEqual([]);
    expect(personal.errors).toEqual([]);
    expect(managerSession.unknown).toEqual([]);
    expect(personal.unknown).toEqual([]);
  });
  fs.writeFileSync(path.join(output, "results.json"), JSON.stringify(results, null, 2));
  await browser.close();
  if (results.some((r) => !r.passed)) process.exitCode = 1;
})();
