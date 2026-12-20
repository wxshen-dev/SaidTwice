/* Capture the running React app with an isolated, labeled PostgreSQL fixture. */
const { chromium } = require("../frontend/node_modules/playwright-core");
const { mkdir } = require("node:fs/promises");
const path = require("node:path");

const courseId = Number(process.env.SAIDTWICE_QA_COURSE_ID);
if (!Number.isInteger(courseId) || courseId < 1) {
  throw new Error("Set SAIDTWICE_QA_COURSE_ID to the isolated fixture course ID");
}

async function main() {
  const output = path.join(__dirname, "frontend", "phase-5");
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    headless: true,
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript((id) => localStorage.setItem("saidtwice_course_id", String(id)), courseId);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto("http://127.0.0.1:5173/");
    await page.getByRole("heading", { name: "Today", exact: true }).waitFor();
    await page.locator('.agenda[data-view="week"]').waitFor();
    await page.locator('.pick-scope').waitFor();
    await page.screenshot({ path: path.join(output, `today_actual_${width}.png`) });
    await page.goto("http://127.0.0.1:5173/exam");
    await page.getByRole("heading", { name: "Assessment priorities" }).waitFor();
    await page.getByText("53 concepts").waitFor();
    await page.screenshot({ path: path.join(output, `exam_actual_${width}.png`) });
    if (width === 1440) {
      await page.screenshot({ path: path.join(output, "exam_actual_1440_full.png"), fullPage: true });
      await page.getByRole("button", { name: "Generalization", exact: true }).click();
      await page.getByRole("region", { name: "Exam decision for Generalization" }).waitFor();
      await page.screenshot({ path: path.join(output, "exam_editor_actual_1440.png") });
    }
    const metrics = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
    console.log(`${width}x${height}: Today and Exam saved; Exam document width ${metrics.document}/${metrics.viewport}`);
  }
  await browser.close();
  if (errors.length) throw new Error(`Browser page errors: ${errors.join("; ")}`);
  console.log(`Screenshots: ${output}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
