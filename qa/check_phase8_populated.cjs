/* Visual and keyboard check with the explicitly unverified reference fixture. */
const { chromium } = require("../frontend/node_modules/playwright-core");
const { mkdir } = require("node:fs/promises");
const path = require("node:path");

const { base, api, openFixture, json, seedPlan } = require("./study_fixture.cjs");
const routes = [
  ["today", "/", "Today"], ["courses", "/courses", "Courses"],
  ["materials", "/materials", "Materials"],
  ["professor", "/lens", "Professor"], ["knowledge", "/knowledge", "Knowledge"],
  ["live", "/live", "Live"],
  ["exam", "/exam", "Exam"], ["study", "/knowledge/recall", "Active recall"],
  ["practice", "/practice", "Practice"], ["settings", "/settings", "Settings"],
];

async function seedWorkflow(request, course) {
  await seedPlan(request, course);
  const routes = await json(await request.get(`${api}/courses/${course.id}/practice-routes`), "practice routes");
  const first = routes.find((item) => item.question_id) ?? routes[0];
  if (first && !first.question_id) await json(await request.post(`${api}/courses/${course.id}/questions/generate`, {
    data: { route_id: first.id },
  }), "publish route question");

  const lectures = await json(await request.get(`${api}/courses/${course.id}/lectures`), "lectures");
  if (!lectures.items.some((item) => item.origin === "fixture")) {
    const lecture = await json(await request.post(`${api}/courses/${course.id}/lectures`, {
      data: { mode: "captions_only", origin: "fixture", permission_confirmed: true },
    }), "create fixture lecture");
    await json(await request.post(`${api}/lectures/${lecture.id}/segments`, {
      data: { sequence: 1, start_ms: 0, end_ms: 7000, text: "QA fixture: compare a study design with its validity threat.", speaker: "Speaker 1" },
    }), "fixture segment");
    await json(await request.post(`${api}/lectures/${lecture.id}/end`), "end fixture lecture");
  }
}

async function main() {
  const output = path.join(__dirname, "frontend", "phase-8", "populated");
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const course = await openFixture(page);
    page.on("request", (r) => {
      if (new URL(r.url()).pathname.startsWith("/reference/")) errors.push("Requested a private reference file");
    });
    await seedWorkflow(page.request, course);
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const [name, route] of routes) {
        const response = await page.goto(`${base}${route}`, { waitUntil: "networkidle" });
        if (!response.ok()) throw new Error(`${name}: HTTP ${response.status()}`);
        await page.locator("main").waitFor();
        await page.waitForTimeout(250);
        const content = await page.locator("main").innerText();
        if (!content.trim()) throw new Error(`${name}: empty main`);
        if (name === "knowledge" && !content.includes("Knowledge")) throw new Error("Knowledge page failed to render");
        if (name === "materials") {
          await page.getByRole("button", { name: "All materials" }).click();
          await page.getByText("TEST FIXTURE — Survey notes", { exact: true }).first().waitFor();
        }
        await page.screenshot({ path: path.join(output, `${name}_${width}.png`), fullPage: true });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (overflow > 1) throw new Error(`${name}: horizontal overflow ${overflow}px at ${width}`);
      }
    }
    // Real keyboard behavior: a native navigation link responds to Enter.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${base}/courses`, { waitUntil: "networkidle" });
    const materialsLink = page.getByRole("link", { name: /Materials/i }).first();
    await materialsLink.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/materials$/);
    await page.goto(`${base}/courses`, { waitUntil: "networkidle" });
    const selected = page.locator('.course-card[aria-current="true"]');
    await selected.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/materials$/);
    await page.goto(`${base}/knowledge`, { waitUntil: "networkidle" });
    await page.locator(".graph-node").first().waitFor();
    if (await page.getByRole("tab", { name: "Reference" }).count() || await page.locator("iframe").count())
      throw new Error("Private reference view exposed");
    await page.screenshot({ path: path.join(output, "knowledge_full_map_1440.png"), fullPage: true });
    const outline = page.getByRole("tab", { name: "Outline" });
    await outline.focus();
    await page.keyboard.press("Enter");
    if (await outline.getAttribute("aria-selected") !== "true") throw new Error("Knowledge Outline tab did not respond to Enter");
    await page.screenshot({ path: path.join(output, "knowledge_outline_1440.png"), fullPage: true });
    await page.getByRole("combobox", { name: "Filter by evidence level" }).selectOption("E3");
    await page.screenshot({ path: path.join(output, "knowledge_e3_1440.png"), fullPage: true });
    await page.getByRole("combobox", { name: "Filter by evidence level" }).selectOption("All");
    await page.goto(`${base}/live`, { waitUntil: "networkidle" });
    await page.getByRole("combobox", { name: "Saved sessions" }).selectOption({ index: 1 });
    const focus = page.getByRole("button", { name: "Focus mode" });
    await focus.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Exit focus mode" }).waitFor();
    await page.screenshot({ path: path.join(output, "live_focus_1440.png"), fullPage: true });
    if (errors.length) throw new Error(errors.join("; "));
    console.log(`Populated fixture ${course.id}: 10 routes × 3 sizes, no page errors/overflow; keyboard navigation, tabs and focus mode passed. ${output}`);
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
