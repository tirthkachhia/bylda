const path = require("node:path");
const fs = require("node:fs");
const { chromium, expect } = require(
  require.resolve("@playwright/test", { paths: [process.env.BYLDA_QA_TOOLS || process.cwd()] }),
);
const base = process.env.BYLDA_QA_URL || "http://127.0.0.1:3000",
  out = process.env.BYLDA_QA_OUTPUT || "/tmp/bylda-v2-continuation";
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
  const errors = [],
    results = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const visit = async (search) => {
    await page.goto(base + "/frontend-v2?" + new URLSearchParams(search));
    await page.locator('.b2-root[data-ready="true"]').waitFor({ timeout: 30000 });
  };
  const check = async (name, fn) => {
    try {
      await fn();
      results.push({ name, passed: true });
    } catch (e) {
      await page
        .screenshot({ path: path.join(out, "failure-" + results.length + ".png") })
        .catch(() => {});
      results.push({ name, passed: false, error: e.message });
    }
    console.log(JSON.stringify(results.at(-1)));
  };
  await check("Canonical team publication has its own cohort", async () => {
    await visit({ node: "6:2104" });
    await expect(
      page
        .locator(".b2-publication")
        .getByRole("heading", { name: "Team behavioral intelligence", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "Discovery is improving. Objections need attention.",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator(".b2-publication")).toContainText("142 analyzed conversations");
    expect(await page.locator(".b2-publication").innerText()).not.toContain("4 of 6 next steps");
  });
  await check("Weekly manager email preserves missing figures", async () => {
    await visit({ node: "138:4565" });
    await expect(
      page.getByRole("heading", { name: "Your weekly leadership intelligence", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".b2-publication")).toContainText("38 analyzed calls");
    await expect(page.locator(".b2-publication .b2-fingerprint")).toHaveCount(0);
    await page.screenshot({ path: path.join(out, "manager-email.png") });
  });
  await check("Personal publication has exactly three print sheets", async () => {
    await visit({ node: "169:4874" });
    await expect(page.locator(".b2-print-sheet")).toHaveCount(3);
    await expect(page.locator(".b2-print-sheet").nth(0)).toContainText("Your behavioral profile");
    await expect(page.locator(".b2-print-sheet").nth(1)).toContainText(
      "Understanding your outcomes",
    );
    await expect(page.locator(".b2-print-sheet").nth(2)).toContainText("Your focus for next week");
    await page
      .locator(".b2-print-sheet")
      .first()
      .screenshot({ path: path.join(out, "print-page-1.png") });
    await page.emulateMedia({ media: "print" });
    await page.pdf({
      path: path.join(out, "personal-three-pages.pdf"),
      format: "A4",
      printBackground: true,
    });
    await page.emulateMedia({ media: "screen" });
  });
  await check("Call filters, density and selection survive investigation", async () => {
    await visit({ area: "calls" });
    await page.getByRole("searchbox", { name: "Search conversations" }).fill("Willow");
    await page.getByRole("button", { name: "More filters", exact: true }).click();
    await page.getByLabel("Density", { exact: true }).selectOption("Technical");
    await page.getByRole("button", { name: "Willow · Discovery", exact: true }).click();
    await page.getByRole("button", { name: "Open call analysis", exact: true }).click();
    await page.getByRole("button", { name: "Back to calls", exact: false }).click();
    await expect(page.getByRole("searchbox", { name: "Search conversations" })).toHaveValue(
      "Willow",
    );
    await expect(page.getByLabel("Density", { exact: true })).toHaveValue("Technical");
  });
  await check("Canonical call save is an unreviewed local observation", async () => {
    await visit({ node: "5:608" });
    await expect(page.getByRole("dialog", { name: "Save to knowledge" })).toBeVisible();
    await page.getByLabel("What this shows", { exact: true }).fill("QA observation only");
    await page.getByRole("button", { name: "Save demonstration observation", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(/Illustrative observation saved in memory/)).toBeVisible();
  });
  await check("Knowledge draft approval preserves published version until review", async () => {
    await visit({ area: "knowledge", view: "edit", id: "price-handling" });
    await page
      .getByLabel("What to do", { exact: true })
      .fill("Ask the comparison. Pause. Then answer it.");
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(
      page.locator(".b2-toolbar .b2-meta").filter({ hasText: "Published v4" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Submit for approval", exact: true }).click();
    await page.getByRole("button", { name: "Review submitted draft", exact: false }).click();
    await page
      .getByRole("button", { name: "Approve and publish demonstration", exact: true })
      .click();
    await expect(page.getByText("Published v5", { exact: true })).toBeVisible();
  });
  await check("Uncertain Ask action checks the original identifier before retry", async () => {
    await visit({ node: "33:3302" });
    await expect(page.getByText(/The save could not be confirmed/)).toBeVisible();
    await page.getByRole("button", { name: "Check status", exact: true }).click();
    await page.getByRole("button", { name: "Confirm demonstration action", exact: true }).click();
    await expect(
      page.getByText("Demonstration completed. No objective was assigned or monitor created.", {
        exact: true,
      }),
    ).toBeVisible();
  });
  await check("Segmentation with small samples stays count-only", async () => {
    await visit({ node: "32:2365" });
    await page.getByRole("button", { name: "Existing coverage", exact: true }).click();
    await expect(
      page.getByText("1 of 2 · too few to interpret a rate", { exact: true }),
    ).toBeVisible();
  });
  await check("Contextual adaptability keeps hypothetical samples separate", async () => {
    await visit({ node: "107:4138" });
    await page.getByRole("button", { name: "Clear question", exact: false }).click();
    await expect(
      page.getByText("5 opportunities · 4 direct responses · 1 clarifies first", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Small hypothetical sample/)).toBeVisible();
  });
  await check("Buyer signal denominators exclude unavailable outcomes", async () => {
    await visit({ node: "32:2959" });
    await expect(page.getByRole("cell").filter({ hasText: "14/17 known" })).toBeVisible();
    await page.getByRole("button", { name: "Repeats the benefit back", exact: true }).click();
    await expect(page.getByText("No outcome split is supplied.", { exact: true })).toBeVisible();
  });
  await check("Recommendation creates one objective through assignment review", async () => {
    await visit({ node: "7:2183" });
    await expect(page.getByText("3/13", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Set up tracking", exact: true }).click();
    const before = new URL(page.url()).searchParams.get("id");
    await expect(page.getByRole("heading", { name: "Set up a coaching objective" })).toBeVisible();
    await page
      .getByRole("checkbox", { name: "Participants have been told what is measured and why." })
      .check();
    await page.getByRole("button", { name: "Review assignment", exact: true }).click();
    await page
      .getByRole("button", { name: "Confirm demonstration assignment", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Clarify before answering · assigned" }),
    ).toBeVisible();
    expect(new URL(page.url()).searchParams.get("id")).toBe(before);
  });
  await check("Recovered views have no mobile document overflow", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const node of [
      "138:4493",
      "138:4565",
      "32:2365",
      "107:4138",
      "32:2959",
      "32:3350",
      "7:2183",
    ]) {
      await visit({ node });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
    await page.screenshot({ path: path.join(out, "recommendation-mobile.png") });
  });
  await check("No uncaught browser errors in recovered views", async () =>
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
