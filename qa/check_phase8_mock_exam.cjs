/* Browser QA for a deterministic mock exam on the isolated fixture service. */
const { chromium } = require("../frontend/node_modules/playwright-core");
const { mkdir } = require("node:fs/promises");
const path = require("node:path");

async function main() {
  const output = path.join(__dirname, "frontend", "phase-8");
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const base = "http://127.0.0.1:8000";
    async function post(url, data) {
      const response = await page.request.post(base + url, { data });
      if (!response.ok()) throw new Error(`${url}: ${response.status()} ${await response.text()}`);
      return response.json();
    }
    const course = await post("/courses", { name: "QA Mock Exam", code: "FIX8" });
    const material = await post(`/courses/${course.id}/materials/text`, { title: "QA course notes", text: Array.from({ length: 22 }, (_, index) => index === 0 ? "Random assignment controls treatment." : index === 21 ? "Sampling controls population inclusion." : `QA filler passage ${index + 1}.`).join("\n\n") });
    const firstPage = (await (await page.request.get(`${base}/courses/${course.id}/materials/${material.id}/passages`)).json()).items;
    const lastPage = (await (await page.request.get(`${base}/courses/${course.id}/materials/${material.id}/passages?offset=20`)).json()).items;
    const passages = [firstPage[0], lastPage[1]];
    const points = [];
    for (const [index, title] of ["Random assignment", "Sampling"].entries()) {
      points.push(await post(`/courses/${course.id}/concepts`, { title, summary: title, source_passage_id: passages[index].id }));
    }
    const route = await post(`/courses/${course.id}/routes`, { position: 1, title: "Distinguish design choices", question: "How does each choice affect a study?", steps: points.map((point, index) => ({ concept_id: point.id, guidance: index ? "Explain sample selection." : "Explain treatment allocation." })) });
    await post(`/courses/${course.id}/questions/generate`, { route_id: route.id });
    const exam = await post(`/courses/${course.id}/assessments`, { title: "QA methods assessment", rules_source: "User-set test rules; not verified course policy" });
    for (const point of points) {
      const response = await page.request.patch(`${base}/assessments/${exam.id}/topics/${point.id}`, { data: { scope: "in", importance: "high", reason: "User-set QA fixture" } });
      if (!response.ok()) throw new Error(`Topic: ${response.status()} ${await response.text()}`);
    }
    await page.addInitScript((id) => { if (!localStorage.getItem("saidtwice_course_id")) localStorage.setItem("saidtwice_course_id", String(id)); }, course.id);
    await page.goto(`http://127.0.0.1:5173/exam?plan=1&assessment=${exam.id}`);
    const panel = page.getByRole("region", { name: "Mock exam" });
    await panel.getByRole("button", { name: "Start self-review" }).click();
    await panel.getByText("How does each choice affect a study?").waitFor();
    if (await panel.getByText("Source-linked criteria for self-review").count()) throw new Error("Rubric leaked before submission");
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(output, `mock_exam_before_${width}.png`) });
      const extent = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (extent[0] > extent[1]) throw new Error(`Mock exam overflows ${width}: ${extent}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await panel.getByRole("textbox", { name: "Answer" }).fill("Assignment addresses treatment bias; sampling addresses who enters the study.");
    await panel.getByRole("button", { name: "Save answer" }).click();
    await panel.getByText("Answer saved.").waitFor();
    await page.reload();
    await panel.getByRole("button", { name: /1\/1 saved/ }).click();
    if (await panel.getByRole("textbox", { name: "Answer" }).inputValue() !== "Assignment addresses treatment bias; sampling addresses who enters the study.") throw new Error("Saved answer did not restore");
    if (await panel.getByText("Source-linked criteria for self-review").count()) throw new Error("Rubric leaked after reload");
    await panel.getByRole("button", { name: "Submit and reveal criteria" }).click();
    await panel.getByText("Source-linked criteria for self-review").waitFor();
    await page.screenshot({ path: path.join(output, "mock_exam_submitted_1440.png"), fullPage: true });
    await panel.getByRole("link", { name: /Sampling · paragraph 22/ }).click();
    await page.getByRole("heading", { name: "Materials" }).waitFor();
    if (!page.url().includes(`passage=${passages[1].id}`)) throw new Error("Source link lost its passage anchor");
    await page.getByText("Sampling controls population inclusion.").waitFor();
    if (!(await page.locator(".passage-row.selected").textContent()).includes("Sampling controls population inclusion.")) throw new Error("Linked passage beyond page one was not selected");
    if (errors.length) throw new Error(errors.join("; "));
    console.log(`Mock exam browser workflow passed: ${output}`);
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
