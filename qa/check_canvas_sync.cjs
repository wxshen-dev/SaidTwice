// Exercise the real React routes with a held, entirely synthetic Canvas request.
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
const root = "http://127.0.0.1:5173";
const library = {
  groups: [],
  activities: [],
  canvas_types: [],
  formats: [],
  methods: [],
  items: [],
  total: 0,
  ready: 0,
  saved: 0,
  discovered: 0,
  review_count: 0,
  work_count: 0,
  matched: 0,
  group_count: 0,
  module_count: 0,
  page_asset_count: 0,
  category_count: 0,
  attention: 0,
  active: "",
  offset: 0,
  limit: 30,
};
const courses = [
  "A",
  "Design seminar ".repeat(22) + "I",
  "Design seminar ".repeat(22) + "II",
].map((name, i) => ({ name, id: i + 1, code: "DS " + (i + 1) }));
const captures = process.env.SYNC_CAPTURES;
async function run() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      hasTouch: true,
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(4500);
    const errors = [],
      posts = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let progress = null,
      last = null,
      release,
      language = "en",
      run = 0;
    await page.route(root + "/api/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice(4);
      const send = (json) => route.fulfill({ json });
      if (path === "/courses")
        return send({ items: courses, total: courses.length });
      if (path === "/canvas/activity") return send({state:"off",courses:{},unread:0,failed:0,revision:null,checked:null});
      if (path === "/settings") return send({ display_language: language });
      if (path === "/settings/inference") return send({});
      if (path === "/canvas/status") return send({ configured: true });
      if (path === "/canvas/test")
        return send({ connected: true, items: [courses[0]] });
      if (path === "/canvas/courses/1/preview")
        return send({ external_course_id: 1, modules: [] });
      if (path === "/canvas/courses/1/import")
        return send({ course_id: 1, created: true });
      if (path.endsWith("/library")) return send(library);
      if (path.endsWith("/summary"))
        return send({ linked: true, progress, last_sync: last });
      if (path.endsWith("/sync-progress")) return send(progress);
      if (path.endsWith("/sync") || path.endsWith("/retry")) {
        posts.push(path + url.search);
        progress = { stage: "pages", done: 20, total: 34 };
        const failed = await new Promise((resolve) => {
          release = resolve;
        });
        progress = null;
        last = {
          run_id: ++run,
          created_at: new Date().toISOString(),
          resource_count: 0,
          sync_failed: failed,
          status: failed ? "partial" : "completed",
          changed: 0,
          elapsed_seconds: 3.25,
        };
        return send(last);
      }
      errors.push(path);
      return route.fulfill({ status: 404, json: {} });
    });
    const btn = (name) => page.getByRole("button", { name, exact: true });
    const options = page
      .locator(".sync-controls button[popovertarget]")
      .first();
    const sync = page.locator(".sync-controls > button").first();
    const status = page.locator(".library-sync [role=status]");
    const layout = async (name, width) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name,
      );
      for (const item of [
        sync,
        options,
        page.locator("#canvas-sync-options"),
        status,
      ]) {
        if (!(await item.isVisible())) continue;
        const rect = await item.boundingBox();
        assert.ok(
          rect.x >= 0 && rect.x + rect.width <= width + 1,
          JSON.stringify({ name, rect }),
        );
      }
      if (captures)
        await page.screenshot({ path: captures + "/" + name + ".png" });
    };
    const sample = async (selector) =>
      page.evaluate((selector) => {
        const elements = [...document.querySelectorAll(selector)];
        const bounds = () => [
          scrollY,
          ...elements.flatMap((el) => {
            const b = el.getBoundingClientRect();
            return [b.x, b.y, b.width, b.height, el.scrollTop];
          }),
        ];
        const start = bounds();
        window.maxShift = 0;
        const measure = () => {
          window.maxShift = Math.max(
            window.maxShift,
            ...bounds().map((v, i) => Math.abs(v - start[i])),
          );
          window.tracking = requestAnimationFrame(measure);
        };
        measure();
      }, selector);
    const stable = async (name) => {
      await page.waitForTimeout(160);
      const peak = await page.evaluate(() => {
        cancelAnimationFrame(window.tracking);
        return window.maxShift;
      });
      console.log(name, "peak movement", peak);
      assert.ok(peak <= 1);
    };
    for (const [width, height, lang] of [
      [390, 844, "zh"],
      [1024, 768, "bilingual"],
      [1920, 1080, "en"],
      [1440, 900, "en"],
    ]) {
      language = lang;
      await page.setViewportSize({ width, height });
      await page.goto(root + "/materials");
      await sync.waitFor();
      if (width === 390) await options.tap();
      else await options.press("Enter");
      await page.locator("#canvas-sync-options:popover-open").waitFor();
      await layout("sync-menu-" + width, width);
      await page.keyboard.press("Escape");
      assert.ok(!(await page.locator("#canvas-sync-options").isVisible()));
      await sample(
        ".heading-actions, .heading-actions > button, .sync-controls > button, .materials-layout",
      );
      const before = await sync.boundingBox();
      await sync.click();
      await status.filter({ hasText: "20/34" }).waitFor();
      assert.ok(await sync.isDisabled());
      assert.deepEqual(await sync.boundingBox(), before);
      await layout("sync-" + width, width);
      assert.ok(posts.at(-1).endsWith("/sync"));
      if (width === 1440) {
        await stable("materials-" + width);
        await page.locator('a[href="/settings"]:visible').first().click();
        await btn("Test read-only connection").waitFor();
        await page.locator('a[href="/materials"]:visible').first().click();
        await status.filter({ hasText: "20/34" }).waitFor();
      }
      release(false);
      await page.locator(".sync-controls > button:enabled").first().waitFor();
      if (width !== 1440) {
        await page
          .locator(".library-sync")
          .filter({ hasText: "3.3 s" })
          .waitFor();
        await stable("materials-" + width);
      }
    }
    await options.click();
    await btn("Full sync").click();
    await status.filter({ hasText: "20/34" }).waitFor();
    assert.ok(!(await page.locator("#canvas-sync-options").isVisible()));
    assert.ok(posts.at(-1).endsWith("/sync?full=true"));
    release(true);
    await btn("Retry failed items").click();
    await status.filter({ hasText: "20/34" }).waitFor();
    assert.ok(posts.at(-1).endsWith("/sync/" + run + "/retry"));
    release(false);
    await page.locator(".library-sync").filter({ hasText: "3.3 s" }).waitFor();
    await page.locator('a[href="/settings"]:visible').first().click();
    for (const label of [
      "Test read-only connection",
      "Preview modules",
      "Add this course locally",
    ])
      await btn(label).click();
    await btn("Sync sources").waitFor();
    await sample(
      ".canvas-sync-actions button, .canvas-sync-actions, .ai-tools-setting",
    );
    await btn("Sync sources").click();
    await page
      .locator(".canvas-sync-actions [role=status]")
      .filter({ hasText: "20/34" })
      .waitFor();
    await layout("sync-settings-1440", 1440);
    await stable("settings");
    assert.ok(posts.at(-1).endsWith("/sync?full=true"));
    release(false);
    await page.getByText("Open Materials").waitFor();
    assert.equal(posts.length, 7);
    assert.deepEqual(errors, []);
    console.log(
      "Canvas UI passed: daily, full, progress, return, retry, onboarding, 4 viewports, 3 languages",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
