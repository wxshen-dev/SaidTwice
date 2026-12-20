/* Study card visual and interaction checks against the isolated synthetic fixture. */
const { chromium } = require("../frontend/node_modules/playwright-core");
const { mkdir } = require("node:fs/promises");
const path = require("node:path");

const { base, api, openFixture, json } = require("./study_fixture.cjs");

async function main() {
  const output = path.join(__dirname, "frontend", "phase-6");
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const { id: courseId } = await openFixture(page);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const conceptPage = await page.request.get(`${api}/courses/${courseId}/concepts?limit=100`);
    const concepts = (await json(conceptPage, "concepts")).items;
    const concept = concepts.find((item) => item.title === "Sampling frame");
    if (!concept) throw new Error("Fixture concept missing");
    await page.goto(`${base}/knowledge/recall?concept=${concept.id}`);
    await page.getByRole("heading", { name: "Active recall", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Professor context" }).waitFor();
    await page.getByText("Unverified reference", { exact: false }).waitFor();
    await page.getByRole("link", { name: "Practice reasoning route" }).waitFor();
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: path.join(output, `study_actual_${width}.png`) });
      const extent = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (extent[0] > extent[1]) throw new Error(`Study overflows ${width}: ${extent}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("link", { name: "View in map", exact: true }).click();
    await page.locator(".focus-anchor").filter({ hasText: concept.title }).waitFor();
    await page.getByRole("button", { name: "Back to map" }).click();
    await page.locator(`#map-concept-${concept.id}.selected:focus`).waitFor();
    await page.goBack();
    const connected = page.locator(".study-related").first();
    await connected.click();
    await page.getByRole("heading", { name: "Professor context" }).waitFor();
    if (!page.url().includes("concept=")) throw new Error("Related concept navigation failed");
    await page.goto(`${base}/knowledge/recall?concept=${concept.id}`);
    await page.getByLabel("Explain it in your own words").fill("The survey misses students who never visit the library.");
    await page.getByRole("button", { name: "Save recall" }).click();
    await page.getByText("Recall saved.", { exact: false }).waitFor();
    await page.reload();
    await page.getByText("The survey misses students", { exact: false }).waitFor();
    await page.getByRole("link", { name: "Practice reasoning route" }).click();
    if (!page.url().includes("/exam/application?route=")) throw new Error("Study to Practice lost route context");
    if (errors.length) throw new Error(errors.join("; "));
  } finally { await browser.close(); }
  console.log(`Study reading, related navigation, recall persistence, route link and screenshots passed: ${output}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
