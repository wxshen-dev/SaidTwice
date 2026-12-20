/* Final route/layout smoke on real React and an isolated PostgreSQL QA course. */
const { chromium } = require("../frontend/node_modules/playwright-core");
const { mkdir } = require("node:fs/promises");
const path = require("node:path");

async function main() {
  const output = path.join(__dirname, "frontend", "phase-8", "page-smoke");
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const response = await page.request.post("http://127.0.0.1:8000/courses", { data: { name: "QA Page Smoke", code: "SMOKE8" } });
    if (!response.ok()) throw new Error(await response.text());
    const course = await response.json();
    await page.addInitScript((id) => { if (!localStorage.getItem("saidtwice_course_id")) localStorage.setItem("saidtwice_course_id", String(id)); }, course.id);
    const routes = [
      ["today", "/"], ["courses", "/courses"],
      ["materials", "/materials"], ["professor", "/lens"], ["knowledge", "/knowledge"],
      ["live", "/live"], ["exam", "/exam"],
      ["study", "/knowledge/recall"], ["practice", "/practice"], ["settings", "/settings"],
    ];
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const [name, route] of routes) {
        const navigation = await page.goto(`http://127.0.0.1:5173${route}`);
        if (!navigation.ok()) throw new Error(`${route} returned ${navigation.status()}`);
        await page.locator("main").waitFor();
        await page.screenshot({ path: path.join(output, `${name}_${width}.png`) });
        const extent = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
        if (extent[0] > extent[1]) throw new Error(`${name} overflows ${width}: ${extent}`);
      }
    }
    if (errors.length) throw new Error(errors.join("; "));
    console.log(`10 routes × 3 viewports passed without page errors or document overflow: ${output}`);
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
