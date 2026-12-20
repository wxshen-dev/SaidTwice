// Browser-only Canvas fixture. Never forwards requests to the backend.
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
const root = "http://127.0.0.1:5173";
const output = process.env.AUTO_CAPTURES;
const courses = [
  { id: 1, code: "ENG 101", name: "A", period: "current" },
  {
    id: 2,
    code: "PHY 202",
    name: "Mechanics and laboratory work ".repeat(13) + "A",
    period: "unknown",
  },
  {
    id: 3,
    code: "PHY 202",
    name: "Mechanics and laboratory work ".repeat(13) + "B",
    period: "past",
  },
].map((c) => ({ ...c, policy: "term" }));
const today = new Date();
today.setHours(16, 0, 0, 0);
const when = today.toISOString();
const before = new Date(today.getTime() - 86400000).toISOString();
const changes = [
  {
    title: "Design proposal",
    changes: ["deadline"],
    old_due: before,
    new_due: when,
  },
  { title: "Resonance and oscillations", changes: ["rubric"] },
  {
    title: "Lecture notes · " + "X".repeat(160) + ".pdf",
    changes: ["content"],
  },
].map((c, i) => ({
  ...c,
  id: 3 - i,
  course_id: i + 1,
  material_id: 10 + i,
  created_at: when,
}));
async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      hasTouch: true,
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(5500);
    let state,
      lang,
      unread,
      revision,
      writes = 0,
      wakes = 0,
      reads = 0,
      fail = false,
      reviewed = false;
    await page.route(root + "/api/**", (r) => {
      const request = r.request(),
        url = new URL(request.url()),
        path = url.pathname.slice(4);
      const send = (json) => r.fulfill({ json });
      if (path === "/settings") return send({ display_language: lang });
      if (path === "/settings/inference") return send({});
      if (path === "/courses")
        return send({ items: courses, total: courses.length });
      if (path === "/canvas/status") return send({ configured: true });
      if (path === "/canvas/activity")
        return send({
          state,
          unread,
          checked: state === "enabled" ? when : null,
          failed: 0,
          revision,
          courses: { 1: revision },
        });
      if (path === "/canvas/auto-sync") {
        if (request.method() === "PUT") {
          const body = request.postDataJSON();
          writes++;
          if (fail) return r.fulfill({ status: 500, json: {} });
          state = body.enabled ? "enabled" : "off";
          if (body.enabled) {
            assert.equal(body.policies["2"], "always");
            assert.deepEqual(body.records, { 2: true });
          }
        }
        return send({
          state,
          items: courses.map((c) => ({
            ...c,
            records: state === "enabled" && c.id === 2,
            record_status:
              state === "enabled" && c.id === 2
                ? { checked: when, count: 32, limited: 1 }
                : null,
          })),
        });
      }
      if (path === "/canvas/auto-sync/wake") {
        wakes++;
        return r.fulfill({ status: 204 });
      }
      if (path === "/canvas/updates")
        return send({
          items: url.searchParams.has("course_id")
            ? reviewed
              ? []
              : changes.slice(0, 1)
            : changes,
          more: false,
        });
      if (path === "/canvas/updates/read") {
        const body = request.postDataJSON();
        if (body.course_id) reviewed = true;
        else unread = 0;
        return r.fulfill({ status: 204 });
      }
      if (path === "/agenda") {
        reads++;
        return send({
          courses,
          slots: [],
          deadlines: [
            {
              id: 14,
              course_id: 1,
              due_at: when,
              title: revision ? "Revised proposal" : "Design proposal",
              origin: "canvas_assignment",
              kind: "assignment",
              activity_kind: "assignment",
            },
          ],
          days_off: [],
          next_after: null,
          truncated: false,
        });
      }
      if (path.endsWith("/graph"))
        return send({
          nodes: [],
          relations: [],
          routes: [],
          groups: [],
          truncated: {},
        });
      if (path.endsWith("/map-labels") || path.endsWith("/checks/levels"))
        return send({});
      errors.push(path);
      return r.fulfill({ status: 404, json: {} });
    });
    const role = (name) => page.getByRole("button", { name, exact: true });
    const dialog = page.locator("dialog[open]");
    const snap = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);
      const overflow = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            "dialog[open],.auto-course,.auto-row,.canvas-changes,.canvas-changes article,.auto-sync",
          ),
        ].map((el) => el.scrollWidth - el.clientWidth),
      );
      assert.ok(
        overflow.every((n) => n <= 1),
        name + JSON.stringify(overflow),
      );
      if (output) await page.screenshot({ path: output + "/" + name + ".png" });
    };
    for (const [width, height, language] of [
      [1440, 900, "en"],
      [390, 844, "zh"],
      [1024, 768, "bilingual"],
      [1920, 911, "en"],
    ]) {
      state = "off";
      lang = language;
      unread = 0;
      revision = null;
      reviewed = false;
      const zh = lang === "zh";
      const start = writes,
        initialWakes = wakes;
      await page.setViewportSize({ width, height });
      await page.goto(root + "/settings");
      const setup = role(zh ? "设置自动同步" : "Set up");
      await setup.waitFor();
      if (zh) await setup.tap();
      else await setup.press("Enter");
      await dialog.locator("select").nth(1).waitFor();
      await snap("policies-" + width);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(writes, start);
      assert.equal(wakes, initialWakes);
      await setup.click();
      const option = dialog.getByRole("checkbox").nth(1);
      assert.equal(await option.isChecked(), false);
      await dialog.locator("select").nth(1).selectOption("off");
      assert.ok(await option.isDisabled());
      await dialog.locator("select").nth(1).selectOption("always");
      await option.press("Space");
      assert.ok(await option.isChecked());
      const save = role(zh ? "授权只读自动同步" : "Allow read-only auto-sync");
      fail = true;
      await save.click();
      await dialog.locator("[role=alert]").waitFor();
      fail = false;
      assert.equal(state, "off");
      await save.click();
      await role(zh ? "关闭" : "Turn off").waitFor();
      await snap("enabled-" + width);
      await role(zh ? "管理课程" : "Manage courses").click();
      await dialog.locator(".record-option small").waitFor();
      assert.ok(await option.isChecked());
      await snap("records-" + width);
      await page.keyboard.press("Escape");
      await page.goto(root + "/");
      await page
        .getByText("Design proposal", { exact: true })
        .first()
        .waitFor();
      const first = reads;
      unread = 3;
      revision = when;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page
        .getByText("Revised proposal", { exact: true })
        .first()
        .waitFor();
      assert.equal(reads, first + 1);
      await snap("today-" + width);
      await page.locator(".canvas-updates button").click();
      await dialog.locator("article").nth(2).waitFor();
      assert.ok((await dialog.textContent()).includes("→"));
      assert.equal(
        await dialog.locator("article a").first().getAttribute("href"),
        "/materials?course=1&material=10",
      );
      await snap("changes-" + width);
      await dialog.locator("footer .primary").click();
      await page.locator(".canvas-updates").waitFor({ state: "hidden" });
      await page.goto(root + "/knowledge");
      await page.locator(".canvas-updates button").click();
      await dialog.locator("article").waitFor();
      await snap("evidence-" + width);
      await dialog.locator("footer .primary").click();
      await page.locator(".canvas-updates").waitFor({ state: "hidden" });
      assert.ok(reviewed && !unread);
      await page.goto(root + "/settings");
      await role(zh ? "关闭" : "Turn off").click();
      await setup.waitFor();
      assert.equal(state, "off");
      assert.ok(wakes > initialWakes);
      console.log(
        "Permission, retry, live schedule, change list, evidence, disable",
        width,
      );
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
