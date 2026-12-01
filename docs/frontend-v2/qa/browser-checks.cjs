/** Run with BYLDA_QA_TOOLS pointing to an isolated directory containing @playwright/test. */
const path = require("node:path");
const { chromium, expect } = require(
  require.resolve("@playwright/test", { paths: [process.env.BYLDA_QA_TOOLS || process.cwd()] }),
);
const fs = require("node:fs");
const base = process.env.BYLDA_QA_URL || "http://127.0.0.1:3000";
const output = process.env.BYLDA_QA_OUTPUT || "/tmp/bylda-v2-qa";
fs.mkdirSync(output, { recursive: true });
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BYLDA_CHROMIUM || "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  expect.configure({ timeout: 15000 });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  const results = [];
  const visit = async (area = "", view = "", id = "", role = "manager") => {
    await page.goto(
      `${base}/frontend-v2?${new URLSearchParams({ area: area || "home", view, id, role })}`,
    );
    await expect(
      page.getByText("Illustrative demo · no backend writes", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".b2-root")).toHaveAttribute("data-ready", "true");
  };
  const check = async (name, fn) => {
    try {
      await fn();
      results.push({ name, passed: true });
    } catch (e) {
      await page
        .screenshot({ path: path.join(output, `failure-${results.length}.png`) })
        .catch(() => {});
      results.push({ name, passed: false, error: e.message });
    }
    console.log(JSON.stringify(results.at(-1)));
  };
  await check("Manager home to Acme evidence", async () => {
    await visit();
    await expect(
      page.getByRole("navigation", { name: "Primary destinations" }).getByRole("button"),
    ).toHaveCount(4);
    await page.getByRole("button", { name: "Inspect evidence", exact: false }).click();
    await expect(
      page.getByRole("heading", { name: "Acme · Discovery", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "09:18 representative:", exact: false }).first().click();
    await expect(page.getByRole("slider", { name: "Evidence position" })).toHaveValue("558");
    await page.screenshot({ path: path.join(output, "call-desktop.png") });
  });
  await check("Calls search, clearing, sorting and density", async () => {
    await visit("calls");
    await page.getByRole("searchbox", { name: "Search conversations" }).fill("Willow");
    await expect(page.getByRole("button", { name: "Willow · Discovery", exact: true })).toHaveCount(
      1,
    );
    await expect(page.getByRole("button", { name: "Acme · Discovery", exact: true })).toHaveCount(
      0,
    );
    await page.getByRole("searchbox", { name: "Search conversations" }).fill("no-such-call");
    await expect(page.getByRole("heading", { name: "No matching conversations" })).toBeVisible();
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await page.getByRole("button", { name: "More filters", exact: true }).click();
    await page.getByLabel("Density", { exact: true }).selectOption("Technical");
    await expect(page.getByRole("columnheader", { name: "Source ID / status" })).toBeVisible();
    await page.getByLabel("Sort", { exact: true }).selectOption("title");
  });
  await check("Import consent and honest demonstration receipt", async () => {
    await visit("calls");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await page.getByLabel("Audio or transcript", { exact: true }).setInputFiles({
      name: "test.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic QA transcript. No customer data."),
    });
    await expect(page.getByRole("button", { name: "Validate file", exact: true })).toBeDisabled();
    await page
      .getByRole("checkbox", { name: "I have the right to analyze this recording." })
      .check();
    await page.getByRole("button", { name: "Validate file", exact: true }).click();
    await expect(
      page.getByText(
        "Demonstration only. File validated locally; nothing was uploaded or analyzed.",
        { exact: true },
      ),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
  await check("Representative scoping and peer evidence denial", async () => {
    await visit("home", "", "", "representative");
    await expect(
      page.getByRole("heading", { name: "Clarify the concern before answering." }),
    ).toBeVisible();
    await visit("calls", "", "", "representative");
    await expect(page.getByRole("button", { name: "Summit · Review", exact: true })).toHaveCount(0);
    await visit("call", "", "summit", "representative");
    await expect(page.getByRole("heading", { name: "Conversation unavailable" })).toBeVisible();
    await visit("admin", "", "", "representative");
    await expect(
      page.getByRole("heading", { name: "Organization administration is restricted" }),
    ).toBeVisible();
  });
  await check("Behavioral evidence investigation and sample limits", async () => {
    await visit("intelligence");
    await expect(page.getByRole("heading", { name: "Behavioral landscape" })).toBeVisible();
    await page.getByRole("tab", { name: "Compare periods", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Comparable observation periods" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Supporting evidence", exact: false }).click();
    await expect(
      page.getByRole("heading", { name: "Acme · Discovery", exact: true }),
    ).toBeVisible();
  });
  await check("People dossier to coaching draft with review", async () => {
    await visit("people");
    await page.getByRole("button", { name: "Plan coaching", exact: false }).click();
    await expect(
      page.getByRole("dialog", { name: "Create a development objective" }),
    ).toBeVisible();
    await page
      .getByLabel("Behavioral objective", { exact: true })
      .fill("Ask one clarifying question");
    await page.getByRole("button", { name: "Create demonstration draft", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Ask one clarifying question · draft" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Review assignment", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Review objective transition" })).toBeVisible();
    await page.getByRole("button", { name: "Confirm assigned", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Ask one clarifying question · assigned" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Accept objective", exact: true }).click();
    await page.getByRole("button", { name: "Confirm accepted", exact: true }).click();
    await page.getByRole("button", { name: "Start observation", exact: true }).click();
    await page.getByRole("button", { name: "Confirm observing", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Ask one clarifying question · tracking" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Complete objective", exact: true })).toHaveCount(
      0,
    );
  });
  await check("Existing objective retains insufficient-evidence state", async () => {
    await visit("development");
    await expect(
      page.getByText(
        "12 of 20 eligible situations collected. Evidence is insufficient for the planned review.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Review measurement", exact: true })).toHaveCount(
      0,
    );
  });
  await check("Same report snapshot in reader, email and print", async () => {
    await visit("reports");
    await page
      .locator(".b2-archive-row")
      .filter({
        has: page.getByRole("heading", { name: "Weekly behavioral intelligence", exact: true }),
      })
      .getByRole("button", { name: "Read report", exact: false })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Strong discovery. A different approach under hesitation.",
        exact: true,
      }),
    ).toBeVisible();
    const snapshot = await page.locator(".b2-publication footer").textContent();
    await page.getByRole("combobox", { name: "Report presentation" }).selectOption("email");
    await expect(page.locator(".b2-publication footer")).toHaveText(snapshot);
    await page.getByRole("combobox", { name: "Report presentation" }).selectOption("print");
    await expect(page.locator(".b2-publication footer")).toHaveText(snapshot);
    await page.screenshot({ path: path.join(output, "report-desktop.png") });
    await page.emulateMedia({ media: "print" });
    await page.pdf({
      path: path.join(output, "report-print.pdf"),
      format: "A4",
      printBackground: true,
    });
    await page.emulateMedia({ media: "screen" });
  });
  await check(
    "Ask continuous conversation, inline evidence, confirmation and restoration",
    async () => {
      await visit();
      await page.keyboard.press("Control+k");
      await expect(page.getByRole("region", { name: "Ask Bylda conversation" })).toBeVisible();
      await page
        .getByRole("textbox", { name: "Message to Ask Bylda" })
        .fill("Create a coaching objective");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Objection clarification investigation" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Confirm demonstration action", exact: true }).click();
      await expect(
        page.getByText("Demonstration completed. No objective was assigned or monitor created.", {
          exact: true,
        }),
      ).toBeVisible();
      await page
        .getByRole("textbox", { name: "Message to Ask Bylda" })
        .fill("Does this cause revenue improvement?");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(
        page.getByText(/These observational counts cannot establish causation/),
      ).toBeVisible();
      await page.getByRole("button", { name: "Expand full view", exact: false }).first().click();
      await expect(page.getByRole("region", { name: "Ask Bylda conversation" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("button", { name: "Search or Ask Bylda", exact: true }),
      ).toBeFocused();
      await page.reload();
      await expect(page.locator(".b2-root")).toHaveAttribute("data-ready", "true");
      await page.getByRole("button", { name: "Search or Ask Bylda", exact: true }).click();
      await expect(
        page.getByText("Does this cause revenue improvement?", { exact: true }),
      ).toBeVisible();
      await page.screenshot({ path: path.join(output, "ask-desktop.png") });
    },
  );
  await check("Access validation and onboarding first value", async () => {
    await visit("access", "register");
    await page.getByLabel("Full name", { exact: true }).fill("Synthetic Reviewer");
    await page.getByLabel("Work email", { exact: true }).fill("reviewer@example.com");
    await page.getByLabel("Password", { exact: true }).fill("SyntheticPassword42");
    await page.getByRole("checkbox", { name: "I accept the terms and privacy notice" }).check();
    await page.getByRole("button", { name: "Continue demonstration", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
    await page.getByRole("button", { name: "Preview verified state" }).click();
    await expect(page.getByRole("heading", { name: "Set up your organization" })).toBeVisible();
    for (let i = 0; i < 4; i++)
      await page
        .getByRole("button", {
          name: i === 2 ? "Validate invitations" : "Continue demonstration",
          exact: true,
        })
        .click();
    await expect(
      page.getByRole("heading", { name: "Connect a conversation source" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue demonstration", exact: true }).click();
    await page.getByLabel("Audio or transcript", { exact: true }).setInputFiles({
      name: "qa.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic example"),
    });
    await page
      .getByRole("checkbox", { name: "I have the right to analyze this recording." })
      .check();
    await page.getByRole("button", { name: "Continue demonstration", exact: true }).click();
    await page.getByRole("button", { name: "Preview first intelligence", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "One thing worth checking this week" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Go to home", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Discovery is improving. Objections need attention." }),
    ).toBeVisible();
  });
  await check("Administration and recovery specimens", async () => {
    await visit("admin");
    await page.getByRole("tab", { name: "Security", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Two-step verification", exact: true }),
    ).toBeVisible();
    await visit("states");
    await page.getByLabel("Review state", { exact: true }).selectOption("error");
    await expect(
      page.getByRole("heading", { name: "Intelligence could not load", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Return to home", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Discovery is improving. Objections need attention." }),
    ).toBeVisible();
  });
  await check("Keyboard dock navigation and modal focus recovery", async () => {
    await visit();
    const home = page
      .getByRole("navigation", { name: "Primary destinations" })
      .getByRole("button", { name: "Home", exact: true });
    await home.focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      page
        .getByRole("navigation", { name: "Primary destinations" })
        .getByRole("button", { name: "Calls", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("searchbox", { name: "Search conversations" })).toBeVisible();
  });
  await check("Responsive 390, 834, 1024 and 1440 layouts", async () => {
    for (const width of [390, 834, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const area of [
        "home",
        "calls",
        "intelligence",
        "people",
        "prospects",
        "knowledge",
        "reports",
        "development",
        "admin",
      ]) {
        await visit(area);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
      }
      await visit();
      await page.screenshot({ path: path.join(output, `home-${width}.png`) });
    }
  });
  await check("No uncaught browser errors", async () => expect(pageErrors).toEqual([]));
  const report = {
    results,
    pageErrors,
    passed: results.filter((r) => r.passed).length,
    total: results.length,
  };
  fs.writeFileSync(path.join(output, "results.json"), JSON.stringify(report, null, 2));
  await browser.close();
  if (report.passed !== report.total) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
