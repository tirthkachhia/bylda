const path = require("node:path");
const fs = require("node:fs");
const { chromium, expect } = require(
  require.resolve("@playwright/test", { paths: [process.env.BYLDA_QA_TOOLS || process.cwd()] }),
);
const base = process.env.BYLDA_QA_URL || "http://127.0.0.1:3000",
  out = process.env.BYLDA_QA_OUTPUT || "/tmp/bylda-v2-final-references";
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BYLDA_CHROMIUM || "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(10000);
  const results = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const visit = async (search) => {
    await page.goto(
      base +
        "/frontend-v2?" +
        new URLSearchParams(typeof search === "string" ? { node: search } : search),
    );
    await page.locator('.b2-root[data-ready="true"]').waitFor({ timeout: 30000 });
  };
  const check = async (name, run) => {
    if (process.env.BYLDA_QA_MATCH && !name.includes(process.env.BYLDA_QA_MATCH)) return;
    try {
      await run();
      results.push({ name, passed: true });
    } catch (e) {
      await page
        .screenshot({ path: path.join(out, "failure-" + results.length + ".png") })
        .catch(() => {});
      results.push({ name, passed: false, error: e.message });
    }
    console.log(JSON.stringify(results.at(-1)));
  };
  await check("Administration tabs retain keyboard focus", async () => {
    await visit({ area: "admin" });
    await page.getByRole("tab", { name: "Organization", exact: true }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("tab", { name: "Workspaces", exact: true })).toBeFocused();
    await expect(page.getByRole("heading", { name: "Workspaces", exact: true })).toBeVisible();
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: "Audit log", exact: true })).toBeFocused();
    await page.keyboard.press("Home");
    await expect(page.getByRole("tab", { name: "Organization", exact: true })).toBeFocused();
  });
  await check("Team access changes remain reviewed local state", async () => {
    await visit("7:2942");
    await page
      .getByRole("row")
      .filter({ hasText: "Jordan Richards" })
      .getByRole("button", { name: "Manage", exact: false })
      .click();
    await page.getByLabel("Proposed member role", { exact: true }).selectOption("Manager");
    await page.getByRole("button", { name: "Review access change", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Make Jordan a manager?", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Review demonstration role change", exact: true })
      .click();
    await expect(
      page.getByText("Current illustrative role: Manager", { exact: true }),
    ).toBeVisible();
    expect(new URL(page.url()).searchParams.get("role")).toBe("manager");
    await page.getByRole("tab", { name: "Team", exact: true }).click();
    await expect(page.getByRole("row").filter({ hasText: "Jordan Richards" })).toContainText(
      "Manager",
    );
  });
  await check(
    "Integration review preserves missing outcomes and starts no provider flow",
    async () => {
      await visit("83:8230");
      await expect(
        page.getByText(/outcomes after Nov 22 show as missing, not as losses/),
      ).toBeVisible();
      await page.getByRole("button", { name: "Reconnect", exact: false }).click();
      await expect(
        page.getByRole("heading", { name: "Connect CRM outcomes", exact: true }),
      ).toBeVisible();
      const before = page.url();
      await page
        .getByRole("button", { name: "Review provider connection draft", exact: true })
        .click();
      expect(page.url()).toBe(before);
      await expect(
        page.getByText("Draft reviewed locally. No backend changes were saved.", { exact: true }),
      ).toBeVisible();
    },
  );
  await check("Deletion draft requires the exact phrase and preserves the call", async () => {
    await visit("33:4238");
    const dialog = page.getByRole("dialog");
    const review = dialog.getByRole("button", { name: "Review deletion draft", exact: true });
    await expect(review).toBeDisabled();
    await page.getByLabel("Type DELETE to confirm", { exact: true }).fill("DELETE");
    await review.click();
    await expect(dialog).toHaveCount(0);
    await page
      .getByRole("navigation", { name: "Primary destinations" })
      .getByRole("button", { name: "Calls", exact: true })
      .click();
    await expect(page.getByRole("button", { name: "Acme · Discovery", exact: true })).toBeVisible();
  });
  await check("Audit filter changes the illustrative result set", async () => {
    await visit("33:3905");
    await page.getByLabel("Filter audit events", { exact: true }).selectOption("System");
    await expect(page.locator(".b2-admin-content tbody tr")).toHaveCount(1);
    await expect(page.locator(".b2-admin-content tbody")).toContainText("Integration disconnected");
  });
  await check("Separate complete review never completes the 12-of-20 objective", async () => {
    await visit("33:3605");
    await expect(page.getByText(/\+41.4 percentage points/)).toBeVisible();
    await page.getByRole("button", { name: "Mark objective complete", exact: true }).click();
    await page.getByRole("button", { name: "Confirm demonstration review", exact: true }).click();
    await expect(page.getByText(/jordan-comparison-example · v2 · completed/)).toBeVisible();
    await page.getByRole("button", { name: "Objectives", exact: false }).click();
    await expect(page.getByText(/12 of 20 eligible situations collected/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Complete objective", exact: true })).toHaveCount(
      0,
    );
  });
  await check("Follow-up reopening keeps identity and reviews a new window", async () => {
    await visit("33:3738");
    await expect(page.getByRole("cell", { name: "2 of 4", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Set a reminder", exact: true }).click();
    await expect(
      page.getByText("Reminder draft reviewed locally. No reminder was scheduled.", {
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Reopen objective", exact: true }).click();
    await page.getByLabel("New eligible-situation target", { exact: true }).fill("4");
    await page.getByRole("button", { name: "Confirm demonstration review", exact: true }).click();
    await expect(
      page
        .getByRole("dialog")
        .getByText("Choose a later end date and a target above the collected sample.", {
          exact: true,
        }),
    ).toBeVisible();
    await page.getByLabel("New eligible-situation target", { exact: true }).fill("10");
    await page.getByLabel("New observation end", { exact: true }).fill("2027-01-11");
    await page.getByRole("button", { name: "Confirm demonstration review", exact: true }).click();
    await expect(page.getByText(/priya-follow-up-example · v2 · observing/)).toBeVisible();
  });
  await check("Methodology and approved examples open their own workflow", async () => {
    await visit({ area: "knowledge", view: "methodology" });
    await expect(
      page.getByRole("heading", { name: "Northline sales methodology", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Propose a change", exact: false }).click();
    await expect(page.getByLabel("What to do", { exact: true })).toHaveValue(
      /Understand the situation/,
    );
    await visit({ area: "knowledge", view: "winning-examples", role: "representative" });
    await expect(page.locator(".b2-example-row")).toHaveCount(2);
    await expect(page.getByText("In review", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Review example", exact: true }).first().click();
    await expect(
      page.getByRole("dialog").getByRole("button", { name: "Recording unavailable", exact: true }),
    ).toBeDisabled();
  });
  await check("Skeleton offers recovery after ten seconds", async () => {
    await visit("33:4478");
    await expect(
      page.getByRole("heading", { name: "Conversations are taking longer to load", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "Retry loading specimen", exact: true }).click();
    await expect(page.locator(".b2-skeleton[aria-busy=true]")).toBeVisible();
  });
  await check(
    "Conflicting evidence and incompatible definitions retain source counts",
    async () => {
      await visit("7:4613");
      await expect(page.getByText(/No direction is stated/)).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Concern persisted after pause", exact: true }),
      ).toBeVisible();
      await visit("7:4703");
      await expect(page.getByRole("cell", { name: "22 of 30", exact: true })).toBeVisible();
      await expect(page.getByRole("cell", { name: "11 of 17", exact: true })).toBeVisible();
      expect(await page.locator(".b2-surface").innerText()).not.toContain("percentage points");
    },
  );
  await check("Retry retains existing findings and never replays a write", async () => {
    await visit("33:5955");
    await expect(page.getByText("Evidence did not load", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(
      page.getByText(/Existing finding and counts are unchanged; no write was repeated/),
    ).toBeVisible();
  });
  await check("Undo restores review membership without deleting evidence", async () => {
    await visit("33:5622");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByText("Review-list change undone", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Review queue", exact: true }).click();
    await expect(page.getByRole("button", { name: "Summit · Review", exact: true })).toBeVisible();
  });
  await check("Canonical send and dispute dialogs remain explicit local reviews", async () => {
    await visit("33:5488");
    await expect(
      page.getByRole("dialog", { name: "Send this report to 8 representatives?", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Review demonstration send", exact: true }).click();
    await expect(
      page.getByText("Delivery draft reviewed. No email was sent.", { exact: true }),
    ).toBeVisible();
    await visit("33:6160");
    await page.getByLabel("Manager reply", { exact: true }).fill("Review the preceding context.");
    await page.getByRole("button", { name: "Review demonstration uphold", exact: true }).click();
    await expect(page.getByText(/Uphold dispute recorded locally/)).toBeVisible();
  });
  await check("All recovered references have reachable mobile presentations", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    const nodes = [
      "33:3605",
      "33:3738",
      "7:2942",
      "7:3173",
      "7:3348",
      "7:3488",
      "7:3635",
      "7:3730",
      "7:3851",
      "7:3950",
      "33:3827",
      "33:3905",
      "33:4020",
      "33:4106",
      "33:4238",
      "83:8230",
      "83:8379",
      "83:8528",
      "83:8677",
      "83:8826",
      "7:4035",
      "7:4084",
      "7:4196",
      "7:4348",
      "7:4410",
      "7:4459",
      "7:4508",
      "7:4559",
      "7:4613",
      "7:4703",
      "7:4773",
      "7:4822",
      "7:4867",
      "7:4956",
      "7:5030",
      "33:4415",
      "33:4478",
      "33:4548",
      "33:5062",
      "33:5153",
      "33:5488",
      "33:5622",
      "33:5955",
      "33:6160",
      "33:6415",
    ];
    for (const node of nodes) {
      await visit(node);
      await expect(
        page.getByRole("heading", { name: "This canonical view is blocked", exact: true }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        node,
      ).toBe(true);
    }
    await page.screenshot({ path: path.join(out, "source-health-mobile.png") });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await visit("7:2942");
    await page.screenshot({ path: path.join(out, "team-desktop.png") });
  });
  await check("No uncaught errors in the recovered references", async () =>
    expect(errors).toEqual([]),
  );
  fs.writeFileSync(
    path.join(out, "results.json"),
    JSON.stringify(
      { results, errors, passed: results.filter((r) => r.passed).length, total: results.length },
      null,
      2,
    ),
  );
  await browser.close();
  if (results.some((r) => !r.passed)) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
