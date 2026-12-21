/* Browser workflow on the isolated synthetic fixture. Mutates only saidtwice_test. */
const { chromium } = require("../frontend/node_modules/playwright-core");
const { mkdir } = require("node:fs/promises");
const path = require("node:path");

const { base, openFixture, seedPlan } = require("./study_fixture.cjs");

async function main() {
  const output = path.join(__dirname, "frontend", "phase-5");
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    headless: true,
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const course = await openFixture(page);
    await seedPlan(page.request, course);
    await page.goto(base + "/exam");
    await page.getByRole("link", { name: "Scope, plan & assessment settings" }).click();
    await page.getByRole("button", { name: "Regenerate", exact: true }).waitFor();
    const plan = page.locator(".exam-plan-items");
    await plan.getByText("Sample proportion").waitFor();
    await page.getByRole("searchbox", { name: "Search exam topics" }).focus();
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
    if (focused !== "Exam signals") throw new Error(`Unexpected keyboard focus: ${focused}`);
    await page.getByRole("button", { name: "All", exact: true }).click();
    await page.getByRole("button", { name: "Sample proportion", exact: true }).click();
    const editor = page.getByRole("region", { name: "Exam decision for Sample proportion" });
    await editor.getByLabel("Exam scope").selectOption("out");
    await editor.getByLabel("Importance").selectOption("low");
    await editor.getByLabel("Reason for this decision").fill("Fixture decision: scope excluded after checking course rules");
    await editor.getByRole("button", { name: "Save scope and importance" }).click();
    await editor.getByText(/Decision history \(\d+\)/).waitFor();
    await page.getByRole("button", { name: "Regenerate", exact: true }).click();
    await page.getByText("Scheduled 50/60 min", { exact: false }).waitFor();
    await plan.getByText("Sample proportion").waitFor({ state: "detached" });
    await page.getByRole("spinbutton", { name: "Available minutes" }).fill("120");
    await page.getByRole("button", { name: "Regenerate", exact: true }).click();
    await page.getByText("Scheduled 50/120 min", { exact: false }).waitFor();
    await plan.locator("li").first().getByRole("button", { name: "Complete" }).click();
    await plan.getByRole("button", { name: "Undo complete" }).waitFor();
    await page.reload();
    await plan.getByRole("button", { name: "Undo complete" }).waitFor();
    await plan.locator("li").nth(1).getByRole("button", { name: "Skip" }).click();
    await plan.getByRole("button", { name: "Undo skip" }).waitFor();
    await page.reload();
    await plan.getByRole("button", { name: "Undo skip" }).waitFor();
    await page.screenshot({ path: path.join(output, "exam_workflow_actual_1440.png") });
    console.log("Keyboard, scope exclusion, history, budget, completion, skip and reload persistence passed");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
