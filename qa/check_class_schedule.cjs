// Synthetic course calendars. This check never contacts a real service or starts a lecture.
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
const root = "http://127.0.0.1:5173";
const courses = [
  { id: 1, name: "Morning seminar" },
  { id: 2, name: "Afternoon studio" },
  { id: 3, name: "Independent research" },
];

// Sample the entire interaction, including the frames before the response arrives.
async function checkSelection(page, rows) {
  const list = page.locator(".class-list");
  await list.evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.locator(".context-line .study-btn:enabled").waitFor();
  await page.evaluate(() => {
    const selectors = [
      ".session-setup",
      ".class-subject",
      ".context-line .study-btn",
      ".session-ready .primary",
      ".week-schedule",
      ".schedule-tools",
      ".class-list",
      ".class-row",
      ".class-row:nth-child(2)",
    ];
    function measure() {
      return [
        scrollY,
        document.querySelector(".class-list").scrollTop,
        ...selectors.flatMap((selector) => {
          const rect = document
            .querySelector(selector)
            ?.getBoundingClientRect();
          return rect ? [rect.x, rect.y, rect.width, rect.height] : [Infinity];
        }),
      ];
    }
    const initial = measure();
    window.peak = 0;
    function sample() {
      window.peak = Math.max(
        window.peak,
        ...measure().map((value, i) => Math.abs(value - initial[i])),
      );
      window.frame = requestAnimationFrame(sample);
    }
    sample();
  });
  const first = rows.first().getByRole("button");
  const second = rows.nth(1).getByRole("button");
  if (page.viewportSize().width === 390) await first.tap();
  else await first.click();
  await page.locator(".context-line .study-btn:disabled").waitFor();
  await second.press("Enter");
  await page.getByText("2 excerpts", { exact: true }).waitFor();
  await page.waitForTimeout(320);
  assert.equal(await second.getAttribute("aria-pressed"), "true");
  assert.ok(await second.evaluate((el) => el === document.activeElement));
  assert.equal(await page.getByText("2 excerpts", { exact: true }).count(), 1);
  await first.click();
  await page.getByRole("button", { name: /Retry loading/ }).click();
  await page.getByText("No excerpts", { exact: true }).waitFor();
  await page.waitForTimeout(240);
  const peak = await page.evaluate(() => {
    cancelAnimationFrame(window.frame);
    return window.peak;
  });
  console.log("Max movement", page.viewportSize().width, peak);
  assert.ok(peak <= 1);
}

async function main() {
  const browser = await chromium.launch({
    executablePath:
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    headless: true,
  });
  try {
    const page = await browser.newPage({
      reducedMotion: "reduce",
      hasTouch: true,
    });
    page.setDefaultTimeout(4800);
    let firstRequests = 0;
    const errors = [],
      requests = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(new Date(2026, 0, 5, 10, 15));
    await page.route(root + "/api/**", async (r) => {
      const url = new URL(r.request().url());
      const path = url.pathname.slice(4);
      const respond = (json) => r.fulfill({ json });
      if (r.request().method() === "GET") {
        if (path === "/canvas/activity") return respond({state:"off",courses:{},unread:0,failed:0,revision:null,checked:null});
      if (path === "/settings") return respond({ display_language: "en" });
        if (path === "/settings/inference")
          return respond({ study_cli_enabled: false });
        if (path === "/courses")
          return respond({ items: courses, total: courses.length });
        if (path.endsWith("/map-labels")) return respond({});
        if (path.endsWith("/lectures")) return respond({ items: [], total: 0 });
        if (path.endsWith("/class-context")) {
          const module = Number(url.searchParams.get("module_id"));
          const count = module === 1 ? ++firstRequests % 3 : 0;
          if (count === 1)
            await new Promise((resolve) => setTimeout(resolve, 260));
          if (count === 2)
            return r.fulfill({
              status: 503,
              json: { detail: "Fixture unavailable" },
            });
          const sources =
            module === 2
              ? [
                  { id: 1, title: "Intro" },
                  { id: 2, title: "Part two" },
                ]
              : [];
          return respond({
            modules: [
              { id: 1, title: "A" },
              { id: 2, title: "Module 2: " + "Long topic ".repeat(45) },
            ],
            sources,
            background: sources.length ? "Fixture" : "",
            module_id: module || null,
            more: false,
          });
        }
        if (path === "/class-schedule") {
          const ids = url.searchParams.getAll("course_id");
          requests.push(ids);
          const id = Number(ids[0]);
          const slots = Array.from(
            { length: id === 1 ? 10 : id === 2 ? 100 : 0 },
            (_, i) => {
              const moved = id === 2 && i === 3;
              const offset = id === 1 ? i : 7 * i - (moved ? 6 : 0);
              const day = new Date(Date.UTC(2026, 0, 1 + offset))
                .toISOString()
                .slice(0, 10);
              return {
                course_id: id,
                number: i + 1,
                module_id: i + 1,
                start: day + (id === 1 ? "T10:00" : "T14:00"),
                end: day + (id === 1 ? "T11:00" : "T15:00"),
                module_title:
                  courses[id - 1].name +
                  " · " +
                  (i % 2 ? "Week 主题 " + "X".repeat(150) : "A"),
                canvas_url: "https://school.example.edu/courses/" + id,
                source: moved ? "announcement" : "reviewed",
                source_id: 1,
              };
            },
          );
          return respond({ slots });
        }
      }
      errors.push(path);
      return r.abort();
    });
    await page.goto(root + "/live");
    const rows = page.locator(".class-row");
    await page.getByText("Current class").waitFor();
    for (const id of [1, 2, 3]) {
      if (id !== 1) {
        await page.evaluate(
          (id) => localStorage.setItem("saidtwice_course_id", String(id)),
          id,
        );
        await page.reload();
      }
      await page
        .locator('.nav-course strong[title="' + courses[id - 1].name + '"]')
        .waitFor();
      assert.equal(
        await page.getByRole("link", { name: "Courses", exact: true }).count(),
        1,
      );

      const count = id === 1 ? 10 : id === 2 ? 100 : 0;
      if (count)
        await rows
          .filter({ hasText: courses[id - 1].name })
          .first()
          .waitFor();
      else await page.getByText("No scheduled classes").waitFor();
      assert.equal(await rows.count(), count);
      assert.equal(await page.locator(".week-schedule select").count(), 0);
      assert.equal(await rows.getByRole("link").count(), 0);
      assert.equal(
        await page
          .getByRole("link", { name: "Open Canvas", exact: true })
          .count(),
        count ? 1 : 0,
      );
      assert.equal(
        await page.getByRole("button", { name: "Change module" }).count(),
        0,
      );
      assert.equal(
        await page.getByRole("button", { name: "Review or add" }).count(),
        1,
      );
      if (count) {
        assert.equal(
          await rows.nth(3).locator(".class-week").innerText(),
          id === 1 ? "Week 1" : "Week 4",
        );
        assert.equal(
          await rows.first().locator(".class-week").innerText(),
          "Week 1",
        );
        assert.equal(
          await rows.last().locator(".class-week").innerText(),
          id === 1 ? "Week 2" : "Week " + count,
        );
      }
      assert.equal(
        await page.getByText("Current class").count(),
        id === 1 ? 1 : 0,
      );
      assert.ok(
        (await rows.allInnerTexts()).every((text) =>
          text.includes(courses[id - 1].name),
        ),
      );
      for (const [width, height] of [
        [1440, 900],
        [1024, 768],
        [390, 844],
        [1920, 911],
      ]) {
        await page.setViewportSize({ width, height });
        await page.locator(".menu-toggle").waitFor({
          state: width <= 760 ? "visible" : "detached",
        });
        const edges = await page
          .locator(".live-preparation > section")
          .evaluateAll((sections) =>
            sections.map((s) => {
              const r = s.getBoundingClientRect();
              return [r.left, r.right, r.top, r.bottom];
            }),
          );
        assert.equal(edges.length, 2);
        assert.ok(
          await page
            .locator(".live-preparation > .session-setup:first-child")
            .count(),
        );
        assert.ok(
          await page
            .locator(".live-preparation > .week-schedule:last-child")
            .count(),
        );
        const start = page.getByRole("button", {
          name: "Start session",
          exact: true,
        });
        await page.evaluate(() =>
          window.scrollTo({ top: 0, behavior: "instant" }),
        );
        const bounds = await start.boundingBox();
        assert.ok(
          bounds.y >= 0 && bounds.y + bounds.height <= height,
          JSON.stringify({ id, width, bounds }),
        );
        assert.ok(await start.isDisabled());
        if (count)
          assert.equal(
            await page.locator(".session-ready a").getAttribute("href"),
            "https://school.example.edu/courses/" + id,
          );
        assert.deepEqual(edges[0].slice(0, 2), edges[1].slice(0, 2));
        assert.ok(edges[1][2] > edges[0][3]);
        if (count) {
          await page.emulateMedia({
            reducedMotion: width === 390 ? "reduce" : "no-preference",
          });
          await checkSelection(page, rows);
          const item = rows.last().getByRole("button");
          await item.press("Enter");
          assert.equal(await item.getAttribute("aria-pressed"), "true");
          assert.equal(
            await rows.evaluateAll(
              (r) => new Set(r.map((x) => x.offsetHeight)).size,
            ),
            1,
          );
        }
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
      if (!count) {
        await page.getByRole("button", { name: "Review or add" }).click();
        await page
          .getByPlaceholder("Paste or edit class notes…")
          .fill("Local test notes");
        await page.getByRole("button", { name: "Use locally" }).click();
        await page.getByText("Customized", { exact: true }).waitFor();
      }
    }
    assert.deepEqual(requests, [["1"], ["2"], ["3"]]);
    assert.deepEqual(errors, []);
    console.log("Single-course timetable passed at 4 sizes, 10/100/0 classes.");
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
