// Today on the real app with synthetic local data. Never contacts Canvas or a provider.
const assert = require("node:assert/strict");
const { chromium } = require("../frontend/node_modules/playwright-core");
const path = require("node:path");
const url = "http://127.0.0.1:5173/";
const empty = {
  courses: [],
  slots: [],
  deadlines: [],
  days_off: [],
  next_after: null,
  truncated: false,
};
const courses = [
  { id: 21, code: "ARC 142", name: "Architectural Design" },
  { id: 22, code: "ENV 205", name: "Environmental Science" },
  { id: 23, code: "HIS 310", name: "Social History" },
].map((c) => ({ ...c, term: "Winter 2031" }));
const deadline = (course_id, due_at, title, activity_kind = "assignment") => ({
  id: course_id,
  course_id,
  due_at,
  title,
  kind: "assignment",
  origin: "canvas_assignment",
  activity_kind,
});
const fixture = {
  ...empty,
  courses,
  slots: [
    {
      course_id: 22,
      number: 3,
      start: "2031-01-07T10:00",
      end: "2031-01-07T11:30",
      module_title: "Unit 3 | Coastal ecosystems",
      source: "announcement",
      source_id: 37,
      previous_start: "2031-01-08T10:00",
    },
    {
      course_id: 23,
      number: 4,
      start: "2031-01-10T14:00",
      end: null,
      module_title: "Lecture 4: Cities and trade",
      source: "reviewed",
      source_id: 38,
    },
    {
      course_id: 21,
      number: 6,
      start: "2031-01-13T13:00",
      end: "2031-01-13T15:00",
      module_title: "Week 6 | Light and space",
      source: "syllabus",
      source_id: 39,
    },
  ],
  deadlines: [
    deadline(21, "2030-12-27T12:00:00Z", "Model workshop"),
    deadline(22, "2031-01-07T10:00:00Z", "Field notes", "reading"),
    deadline(23, "2031-01-10T23:59:59Z", "Timeline discussion", "discussion"),
    deadline(21, "2031-01-13T12:59:59Z", "Design_Exercise_2"),
    deadline(21, "2031-01-13T13:00:00Z", "Studio readings", "reading"),
    deadline(22, "2031-01-13T17:00:00Z", "Field report"),
    deadline(23, "2031-01-13T20:00:00Z", "Archive review"),
    {
      ...deadline(21, "2031-02-10T12:00:00Z", "Final review"),
      origin: "manual",
      kind: "exam",
    },
  ],
  days_off: [
    { course_id: 22, day: "2031-01-21", source: "syllabus", source_id: 42 },
  ],
};
async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      timezoneId: "UTC",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(4200);
    await page.clock.setFixedTime(new Date("2031-01-07T08:00:00Z"));
    await page.addInitScript(() =>
      localStorage.setItem("saidtwice_course_id", "23"),
    );
    let data = fixture,
      lang = "en",
      calls = 0,
      fail = false,
      hold;
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.route(url + "api/**", async (route) => {
      const request = route.request(),
        routePath = new URL(request.url()).pathname;
      if (routePath === "/api/canvas/activity") return route.fulfill({json:{state:"off",courses:{},unread:0,failed:0,revision:null,checked:null}});
      if (routePath === "/api/settings") {
        if (request.method() === "PATCH")
          lang = request.postDataJSON().display_language;
        return route.fulfill({ json: { display_language: lang } });
      }
      if (routePath === "/api/courses")
        return route.fulfill({
          json: { items: courses, total: courses.length },
        });
      if (routePath === "/api/course-directory")
        return route.fulfill({
          json: {
            items: courses.map((course) => ({
              ...course, slots: [], weekly: [], linked: false, sync: null,
              instructor: null, instructor_source: null, term_source: null,
            })),
            next_after: null,
          },
        });
      if (
        routePath === "/api/settings/inference" ||
        routePath === "/api/canvas/status"
      )
        return route.fulfill({ json: {} });
      if (routePath === "/api/agenda") {
        calls++;
        if (hold) await hold;
        if (fail)
          return route.fulfill({
            status: 500,
            json: { detail: "fixture error" },
          });
        const cursor = new URL(request.url()).searchParams.get("after");
        if (cursor) {
          assert.equal(cursor, "23");
          return route.fulfill({
            json: {
              ...empty,
              courses: [
                {
                  id: 24,
                  code: "ARC 142.2",
                  name: "Another section",
                  term: "Summer 2031",
                },
              ],
              deadlines: [
                deadline(24, "2031-06-06T15:00:00Z", "Model exhibition"),
              ],
            },
          });
        }
        return route.fulfill({ json: data });
      }
      errors.push(routePath);
      return route.abort();
    });
    const scale = async (i) => {
      await page.locator(".agenda-scales button").nth(i).click();
      await active(["day", "week", "month", "term"][i]);
    };
    const rows = page.locator(".agenda-row");
    const active = async (view) =>
      page.locator('.agenda[data-view="' + view + '"]').waitFor();
    const picker = page.locator(".pick-scope");
    const menu = page.locator("#agenda-scope-menu");
    const filters = menu.locator(".scope-list button");
    const all = menu.locator(":scope > button");
    const widths = [
      [1440, 900],
      [1024, 768],
      [390, 844],
      [1920, 911],
    ];
    async function fit() {
      const fault = await page.evaluate(() => {
        const main = document.querySelector(".content");
        const clipped = [
          ...document.querySelectorAll(
            ".agenda-row,.agenda-strip,.agenda-month,.agenda-heading,.agenda-day",
          ),
        ].filter((el) => el.scrollWidth > el.clientWidth + 1);
        return [
          document.documentElement.scrollWidth - innerWidth,
          main.scrollWidth - main.clientWidth,
          ...clipped.map((e) => e.className),
        ];
      });
      assert.deepEqual(fault, [0, 0]);
    }
    await page.goto(url);
    await active("week");
    const sidebar = page.locator(".sidebar");
    const current = sidebar.locator(".active");
    const navigate = async (href) => {
      if (await sidebar.locator(".menu-toggle").isVisible())
        await sidebar.locator(".menu-toggle").click();
      await sidebar.locator('a[href="' + href + '"]').click();
      await page
        .locator('main[data-page="' + (href.slice(1) || "today") + '"]')
        .waitFor();
      assert.equal(await current.count(), 1);
      assert.equal(await current.getAttribute("href"), href);
      assert.equal(
        await sidebar.locator(".language-modes, [aria-pressed]").count(),
        0,
      );
    };
    await navigate("/courses");
    await page.locator(".course-card[aria-current]").waitFor();
    await navigate("/");
    await active("week");
    assert.equal(await all.getAttribute("aria-pressed"), "true");
    assert.equal(await rows.count(), 9);
    await page.evaluate(() => document.fonts.ready);
    const initial = calls;
    for (const [width, height] of widths) {
      await page.setViewportSize({ width, height });
      await page.locator(".agenda-scales").waitFor();
      const position = await page.locator(".agenda").boundingBox();
      for (const i of [1, 0, 2, 3, 1]) {
        await scale(i);
        await fit();
        const box = await page.locator(".agenda").boundingBox();
        assert.ok(
          Math.abs(box.y - position.y) <= 1 &&
            Math.abs(box.x - position.x) <= 1,
          "unstable sheet " + width,
        );
        if (process.env.TODAY_CAPTURES && i === 1)
          await page.screenshot({
            path: path.join(process.env.TODAY_CAPTURES, width + ".png"),
          });
      }
      console.log("All four views, stable sheet", width);
    }
    await rows.nth(1).focus();
    await page.keyboard.press("Enter");
    const details = page.getByRole("dialog");
    const showName = details.getByRole("button", { name: "Show full name" });
    const fullName = details.getByRole("group", { name: "Full name" });
    await details.getByText("Coastal ecosystems", { exact: true }).waitFor();
    assert.equal(await fullName.isVisible(), false);
    await showName.press("Enter");
    await fullName.getByText("Unit 3 | Coastal ecosystems", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await fullName.waitFor({ state: "hidden" });
    assert.ok(await details.isVisible());
    assert.ok(await showName.evaluate((e) => e === document.activeElement));
    await page.keyboard.press("Escape");
    await details.waitFor({ state: "detached" });
    assert.ok(await rows.nth(1).evaluate((e) => e === document.activeElement));
    await picker.focus();
    await page.keyboard.press("Enter");
    await menu.locator("button[aria-pressed=true]:focus").waitFor();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await picker.locator(".agenda-dot").waitFor();
    assert.ok(await picker.evaluate((e) => e === document.activeElement));
    assert.equal(
      await page.locator(".nav-course strong").textContent(),
      "HIS 310",
    );
    assert.equal(await rows.count(), 3);
    assert.equal(
      await page.evaluate(() => localStorage.getItem("saidtwice_course_id")),
      "23",
    );
    await picker.click();
    await all.click();
    await scale(2);
    await page.locator('.agenda-month button[aria-label^="1/13 "]').click();
    await active("day");
    assert.equal(await rows.count(), 5);
    await scale(1);
    assert.equal(await rows.count(), 9);
    await scale(3);
    await page
      .locator("button.agenda-band")
      .filter({ hasText: "12/23" })
      .click();
    await active("week");
    assert.equal(await rows.count(), 1);
    await page.goBack();
    await active("term");
    await page.locator(".agenda-reset").click();
    await active("week");
    assert.equal(await rows.count(), 9);
    assert.equal(calls, initial);
    await page.setViewportSize({ width: 390, height: 844 });
    await picker.click();
    await filters.nth(1).click();
    await picker.locator(".agenda-dot").waitFor();
    assert.equal(await rows.count(), 3);
    assert.equal(await page.locator("#course-navigation").isVisible(), false);
    await page.reload();
    await active("week");
    assert.equal(await rows.count(), 3);
    await navigate("/settings");
    await page.locator(".language-modes button").last().click();
    await page.locator('html[lang="zh-CN"]').waitFor({ state: "attached" });
    await page.goBack();
    await picker.click();
    assert.equal(await picker.innerText(), "ENV 205");
    await all.click();
    await page.locator(".agenda-kind").getByText("阅读截止").first().waitFor();
    data = { ...fixture, next_after: 23 };
    await page.goto(url + "?view=term");
    await active("term");
    await page.locator(".agenda-range button").nth(1).click();
    await page
      .locator(".agenda-range strong")
      .getByText("Summer 2031")
      .waitFor();
    await page.locator("button.agenda-band").click();
    await rows.getByText("Model exhibition").waitFor();
    data = { ...empty, courses };
    await page.goto(url);
    await page.locator(".agenda-empty").waitFor();
    await scale(3);
    await page.getByText("还没有带日期的安排。").waitFor();
    data = empty;
    await page.goto(url);
    await page.getByText("添加课程", { exact: false }).waitFor();
    let release;
    hold = new Promise((resolve) => (release = resolve));
    fail = true;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.getByRole("status").waitFor();
    release();
    await page.getByRole("alert").waitFor();
    fail = false;
    data = fixture;
    await page.getByText("重试", { exact: true }).click();
    await active("week");
    lang = "bilingual";
    const many = Array.from({ length: 100 }, (_, i) => ({
      id: i + 100,
      code: i === 0 ? null : "LAB 123." + i,
      name:
        i === 0 ? "X" : (i % 2 ? "Workshop" : "建筑设计工作室").repeat(30) + i,
      term: "Term".repeat(50),
    }));
    data = {
      ...empty,
      courses: many,
      deadlines: many.map((c, i) =>
        deadline(
          c.id,
          "2031-01-08T11:00:00Z",
          i ? (i % 2 ? "Project" : "建筑设计报告").repeat(34) + i : "X",
        ),
      ),
    };
    await page.goto(url + "?date=bad&view=bogus&course=99999");
    await active("week");
    assert.equal(await rows.count(), 100);
    assert.equal(await page.locator(".agenda-suffix").count(), 99);
    for (const [width, height] of [...widths, [320, 640]]) {
      await page.setViewportSize({ width, height });
      await picker.click();
      await menu.getByRole("searchbox").fill("Workshop99");
      assert.equal(await filters.count(), 1);
      assert.ok(
        await menu.evaluate((e) => {
          const rect = e.getBoundingClientRect();
          return (
            rect.left >= 0 &&
            rect.right <= innerWidth &&
            rect.bottom <= innerHeight &&
            e.scrollWidth <= e.clientWidth
          );
        }),
      );
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "hidden" });
      for (const i of [1, 2, 3]) {
        await scale(i);
        await fit();
      }
    }
    await scale(1);
    await rows.last().click();
    await page.getByRole("dialog").waitFor();
    assert.ok(
      await page
        .getByRole("dialog")
        .evaluate((e) => e.scrollWidth <= e.clientWidth),
    );
    await page.keyboard.press("Escape");
    assert.deepEqual(errors, []);
    console.log(
      "All courses, scope, drill-down, history, sources, errors, loading, retry, empty and dense states passed",
    );
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
