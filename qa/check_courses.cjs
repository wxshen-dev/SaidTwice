// Local React app with synthetic data. Every API call is intercepted, including writes.
const assert = require("node:assert/strict");
const { chromium } = require("../frontend/node_modules/playwright-core");
const path = require("node:path");
const base = "http://127.0.0.1:5173/courses";
const captures = process.env.COURSE_CAPTURES;
const sizes = [
  [1440, 900],
  [1024, 768],
  [390, 844],
  [1920, 911],
];
const term = "Winter 2031";
const course = (id, name, code) => ({
  id,
  name,
  code,
  term,
  instructor: "Morgan Chen",
  instructor_source: {
    kind: "syllabus",
    material_id: 31,
    passage_id: 73,
    locator_kind: "pdf_page",
    locator_index: 1,
  },
  term_source: { kind: "code" },
  linked: false,
  sync: null,
  weekly: [],
  slots: [6, 13, 20].map((day) => ({
    start: "2031-01-" + String(day).padStart(2, "0") + "T11:00:00",
    end: "2031-01-" + String(day).padStart(2, "0") + "T13:00:00",
    previous_start: null,
    source: "syllabus",
    source_id: 31,
  })),
});
const demo = [
  course(1, "Design for Climate", "ARC 142.1"),
  {
    ...course(2, "Sound and Space", "MUS 220.2"),
    instructor: "Robin Neal",
    slots: [],
    weekly: [
      { day: "wed", start: "10:00", end: "11:00", source: { kind: "record" } },
    ],
  },
  {
    ...course(3, "Reading Landscapes", "GEO 209.4"),
    instructor: "Alex Park",
    linked: true,
    sync: {
      status: "partial",
      failed: false,
      time: "2030-12-04T16:00Z",
      lists: ["pages"],
      attention: 1,
    },
  },
];
demo[0].slots[0] = {
  ...demo[0].slots[0],
  start: "2031-01-07T11:00",
  end: "2031-01-07T13:00",
  previous_start: "2031-01-06T11:00",
  source: "announcement",
};
async function check() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ hasTouch: true });
    page.setDefaultTimeout(4500);
    const issues = [],
      calls = [],
      writes = [];
    let items = demo,
      language = "en",
      failure = false,
      rejectSave = false,
      pendingSave,
      hold;
    page.on("pageerror", (e) => issues.push(e.message));
    await page.addInitScript(() =>
      localStorage.setItem("saidtwice_course_id", "3"),
    );
    await page.route(new URL("/api/**", base).href, async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        key = url.pathname.slice(4);
      calls.push(key);
      const send = (json) => route.fulfill({ json });
      const error = () =>
        route.fulfill({ status: 500, json: { detail: "Unavailable" } });
      if (key === "/canvas/activity") return send({state:"off",courses:{},unread:0,failed:0,revision:null,checked:null});
      if (key === "/settings") return send({ display_language: language });
      if (key === "/course-directory") {
        if (hold) await hold;
        if (failure) return error();
        const after = Number(url.searchParams.get("after"));
        const batch = items.filter((c) => c.id > after);
        return send({
          items: batch.slice(0, 100),
          next_after: batch.length > 100 ? batch[99].id : null,
        });
      }
      if (req.method() === "PATCH" || req.method() === "POST") {
        writes.push([key, req.postDataJSON()]);
        if (pendingSave) await pendingSave;
        if (rejectSave) return error();
        if (key === "/courses") return send({ id: 102, ...req.postDataJSON() });
        if (key === "/courses/1") {
          Object.assign(items[0], req.postDataJSON());
          return send(items[0]);
        }
      }
      if (["/settings/inference", "/canvas/status"].includes(key))
        return send({});
      if (key.endsWith("/summary") || key.endsWith("/library")) return error();
      issues.push(key);
      return error();
    });
    const locate = (s) => page.locator(s);
    const cards = locate(".course-card");
    const trigger = locate(".term-button"),
      menu = locate("#shelf-terms-menu");
    const load = async () => {
      await page.goto(base);
      await cards.first().waitFor();
      await page.evaluate(() => document.fonts.ready);
    };
    async function snap(name) {
      if (!captures) return;
      await page.waitForTimeout(320);
      await page.screenshot({ path: path.join(captures, name + ".png") });
    }
    const fit = () =>
      page.evaluate(() =>
        Math.max(
          ...[
            document.documentElement,
            ...document.querySelectorAll(
              ".shelf-header,.course-grid,dialog[open],:popover-open",
            ),
          ].map((el) => el.scrollWidth - el.clientWidth),
        ),
      );
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      for (const mode of [width === 1024 ? "zh" : "bilingual", "en"]) {
        language = mode;
        await load();
        assert.equal(await cards.count(), 3);
        assert.equal(await fit(), 0);
        if (mode === "en" && width === 390) await locate(".menu-toggle").tap();
        await snap((mode === "en" ? "nav-" : "") + width);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await load();
    assert.equal(calls.includes("/courses"), false);
    const info = locate(".file-info").first();
    await info.focus();
    await page.keyboard.press("Enter");
    await locate("dialog dd").last().waitFor();
    await locate("dialog dd button").last().click();
    assert.match(await locate("dialog ol").innerText(), /Moved from/);
    await page.keyboard.press("Escape");
    await locate("dialog").waitFor({ state: "detached" });
    assert.ok(await info.evaluate((el) => document.activeElement === el));
    await info.click();
    await locate("dialog footer button").first().click();
    await locate("input[name=instructor]").fill("New Name");
    rejectSave = true;
    let releaseSave;
    pendingSave = new Promise((resolve) => { releaseSave = resolve; });
    const request = page.waitForRequest((r) => r.method() === "PATCH");
    await locate("dialog .primary").click();
    await request;
    assert.ok(await locate("dialog header button").isDisabled());
    const instructor = locate("input[name=instructor]");
    assert.equal(await instructor.isEditable(), false);
    await instructor.focus();
    await page.keyboard.type("discarded");
    await page.keyboard.press("Escape");
    await page.mouse.click(2, 2);
    releaseSave();
    pendingSave = null;
    await locate("form [role=alert]").waitFor();
    assert.equal(await instructor.inputValue(), "New Name");
    assert.ok(await instructor.isEditable());
    rejectSave = false;
    await locate("dialog .primary").click();
    await page.getByText("New Name", { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1), ["/courses/1", { instructor: "New Name" }]);
    items = Array.from({ length: 101 }, (_, i) => ({
      ...course(
        i + 1,
        i === 0
          ? "A"
          : (i % 2 ? "分类设计研究" : "Seminar").repeat(21) + " " + i,
        "HIS 216." + i,
      ),
      instructor: "X".repeat(158),
      term:
        i < 8
          ? term
          : i === 100
            ? "Remote block"
            : i % 2
              ? "春季学期".repeat(14)
              : null,
    }));
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [width, height] of [
      ...sizes,
      [320, 640],
      [700, 800],
      [820, 780],
    ]) {
      await page.setViewportSize({ width, height });
      await load();
      assert.equal(await cards.count(), 8);
      assert.equal(await fit(), 0);
      const heights = await cards.evaluateAll((nodes) =>
        nodes.map((el) => el.getBoundingClientRect().height),
      );
      assert.ok(Math.max(...heights) - Math.min(...heights) <= 1);
      const before = await trigger.boundingBox();
      await trigger.click();
      await menu.waitFor();
      const bounds = await menu.boundingBox();
      assert.ok(
        bounds.x >= 0 &&
          bounds.x + bounds.width <= width &&
          bounds.y + bounds.height <= height,
      );
      assert.equal(await fit(), 0);
      await snap("menu-" + width);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Escape");
      assert.deepEqual(await trigger.boundingBox(), before);
      await locate(".file-info").nth(1).tap();
      assert.equal(await fit(), 0);
      const title = locate("dialog h3.full-name");
      assert.ok((await title.innerText()).length < 90);
      await title.locator("button[popovertarget]").first().tap();
      const original = title.locator(".name-popover:popover-open");
      assert.ok((await original.innerText()).length > 90);
      assert.equal(await fit(), 0);
      await page.keyboard.press("Escape");
      await original.waitFor({ state: "hidden" });
      assert.equal(await locate("dialog[open]").count(), 1);
      await page.keyboard.press("Escape");
    }
    await trigger.click();
    await menu.getByText("All terms").click();
    assert.equal(await cards.count(), 101);
    await locate("input[type=search]").fill("no matching entry");
    await locate(".shelf-empty button").click();
    assert.equal(await cards.count(), 101);
    await trigger.click();
    await menu.getByText("Remote block").click();
    assert.equal(await cards.count(), 1);
    await locate(".file-info").tap();
    await locate("dialog dd button").first().tap();
    await page.waitForURL("**/materials?course=101&material=31&passage=73");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("saidtwice_course_id")),
      "101",
    );
    await page.goBack();
    await cards.first().waitFor();
    assert.equal(await cards.count(), 1);
    assert.equal(await trigger.innerText(), "Remote block");
    assert.ok(
      await cards.first().evaluate((el) => document.activeElement === el),
    );
    await trigger.click();
    await menu.getByText("All terms").click();
    await cards.last().scrollIntoViewIfNeeded();
    const scroll = await page.evaluate(() => window.scrollY);
    await cards.last().click();
    await page.waitForURL("**/materials");
    await page.goBack();
    await cards.last().waitFor();
    assert.equal(await cards.count(), 101);
    assert.ok(
      Math.abs((await page.evaluate(() => window.scrollY)) - scroll) <= 1,
    );
    let release;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    failure = true;
    await page.goto(base);
    await locate(".shelf [role=status]").waitFor();
    assert.ok(await locate(".shelf-add").isDisabled());
    release();
    hold = null;
    await locate("[role=alert]").waitFor();
    failure = false;
    items = [];
    await locate("[role=alert] button").click();
    await locate(".shelf-empty").waitFor();
    await locate(".shelf-add").tap();
    await locate(".shelf-choices button").first().tap();
    await page.waitForURL("**/settings#canvas");
    await locate("#canvas").waitFor();
    assert.ok(
      !calls.some(
        (x) =>
          x.startsWith("/canvas/") &&
          !x.endsWith("/summary") &&
          x !== "/canvas/activity" && x !== "/canvas/status",
      ),
    );
    await page.goto(base);
    await locate(".shelf-add:enabled").click();
    await locate(".shelf-choices button").last().click();
    await locate("dialog input[required]").fill(" Studio ");
    await locate("dialog .primary").click();
    await page.waitForURL("**/materials");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("saidtwice_course_id")),
      "102",
    );
    assert.deepEqual(writes.at(-1), [
      "/courses",
      { name: "Studio", code: null, instructor: null, term: null },
    ]);
    assert.deepEqual(issues, []);
    console.log(
      "Courses passed: 7 sizes, 3 language modes, 0/3/101 courses, keyboard and touch, class dates, deep links, edit, retry and add.",
    );
  } finally {
    await browser.close();
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
