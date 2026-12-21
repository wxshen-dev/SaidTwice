/* Browser QA for student-authored, source-linked recall/comparison/case questions. */
const { chromium } = require("../frontend/node_modules/playwright-core");
const { mkdir } = require("node:fs/promises");
const path = require("node:path");

const courseId = Number(process.env.SAIDTWICE_QA_COURSE_ID);
if (!Number.isInteger(courseId) || courseId < 1) throw new Error("Set SAIDTWICE_QA_COURSE_ID");

async function main() {
  const output = path.join(__dirname, "frontend", "phase-6");
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript((id) => { if (!localStorage.getItem("saidtwice_course_id")) localStorage.setItem("saidtwice_course_id", String(id)); }, courseId);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:5173/exam/application");
  await page.getByRole("button", { name: "Create question" }).waitFor();
  for (const kind of ["recall", "comparison", "case"]) {
    await page.getByRole("button", { name: "Create question" }).click();
    const author = page.locator(".practice-author");
    await author.getByLabel("Question type").selectOption(kind);
    await author.getByLabel("Title").fill(`QA ${kind} question`);
    await author.getByLabel("Question prompt").fill(`Explain the ${kind} reasoning using your course source.`);
    await author.getByLabel("Step to check").first().fill("Identify the first relevant course idea.");
    if (kind !== "recall") {
      await author.getByRole("button", { name: "Add step" }).click();
      const second = author.getByLabel("Source concept").nth(1);
      const value = await second.locator("option").nth(1).getAttribute("value");
      await second.selectOption(value);
      await author.getByLabel("Step to check").nth(1).fill("Explain how the second idea changes the conclusion.");
    }
    await author.getByRole("button", { name: "Save question" }).click();
    await author.getByRole("button", { name: "Create question" }).waitFor();
    await page.locator(".practice-kind").getByText(kind.toUpperCase(), { exact: false }).waitFor();
    await page.getByText(`Explain the ${kind} reasoning using your course source.`).waitFor();
    await page.getByRole("heading", { name: "Self-check · Student criteria" }).waitFor({ state: "detached" });
    await page.screenshot({ path: path.join(output, `practice_manual_${kind}_before.png`) });
    await page.getByLabel("Your answer").fill(`My own ${kind} answer to the course question.`);
    await page.getByRole("button", { name: "Submit and reveal rubric" }).click();
    await page.getByRole("heading", { name: "Self-check · Student criteria" }).waitFor();
    const count = await page.getByRole("checkbox").count();
    if (count !== (kind === "recall" ? 1 : 2)) throw new Error(`${kind} rubric step count ${count}`);
    await page.getByRole("checkbox").first().check();
    await page.getByRole("button", { name: "Save self-check" }).click();
    await page.getByText("Self-check saved.", { exact: false }).waitFor();
  }
  await page.screenshot({ path: path.join(output, "practice_manual_case_1440.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(output, "practice_manual_case_390.png") });
  const extent = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  if (extent[0] > extent[1]) throw new Error(`Manual question page overflows mobile: ${extent}`);
  await page.reload();
  await page.getByRole("combobox", { name: "Select a route or question" }).waitFor();
  const caseValue = await page.getByRole("combobox", { name: "Select a route or question" }).locator("option").filter({ hasText: "QA case question" }).getAttribute("value");
  await page.getByRole("combobox", { name: "Select a route or question" }).selectOption(caseValue);
  await page.getByText("Explain the case reasoning", { exact: false }).waitFor();
  const otherResponse = await page.request.post("http://127.0.0.1:8000/courses", { data: { name: "QA other course" } });
  if (!otherResponse.ok()) throw new Error(`Create second course: ${otherResponse.status()}`);
  const otherCourse = await otherResponse.json();
  await page.evaluate((id) => localStorage.setItem("saidtwice_course_id", String(id)), otherCourse.id);
  await page.reload();
  await page.getByText("No application questions yet", { exact: true }).waitFor();
  if (await page.getByText(/Explain the (recall|comparison|case) reasoning/).count()) {
    throw new Error("A question from the previous course is still visible");
  }
  if (errors.length) throw new Error(errors.join("; "));
  await browser.close();
  console.log(`Manual recall/comparison/case creation, submission, persistence and isolation passed: ${output}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
