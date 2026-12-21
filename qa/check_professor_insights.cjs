// Synthetic courses, including delayed responses. Every API operation stays in this browser.
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
const site = "http://127.0.0.1:5173";
const pair = (en) => ({ en, zh: en });
const course = { id: 2, name: "Long name ".repeat(40) };
const items = Array.from({ length: 22 }, (_, n) => ({
  id: n + 1,
  concept_id: n + 1,
  concept: "Methods " + n,
  facet: "depth",
  scope: "class",
  title: pair(
    n === 0 ? "A" : n === 1 ? "Z".repeat(230) : "Shared prefix · Method " + n,
  ),
  decision: "open",
  updated_at: "2026-02-02",
  changed: true,
}));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function test(browser, width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    hasTouch: width === 390,
    reducedMotion: width === 390 ? "reduce" : "no-preference",
  });
  page.setDefaultTimeout(5000);
  let blank = true,
    failList = true,
    failSave = true,
    review = { decision: "open", note: "" };
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() =>
    localStorage.setItem("saidtwice_course_id", "2"),
  );
  await page.route(site + "/api/**", async (route) => {
    const r = route.request(),
      u = new URL(r.url()),
      p = u.pathname.slice(4);
    const reply = (json) => route.fulfill({ json });
    const fail = () =>
      route.fulfill({ status: 500, json: { detail: "Unavailable" } });
    if (r.method() === "PUT" && p.endsWith("/insights/3/review")) {
      if (failSave) {
        failSave = false;
        return fail();
      }
      review = r.postDataJSON();
      return reply(review);
    }
    if (r.method() !== "GET") {
      errors.push(p);
      return route.abort();
    }
    if (p === "/settings") return reply({ display_language: "en" });
    if (p === "/canvas/activity")
      return reply({ state: "off", courses: {}, unread: 0, failed: 0, revision: null, checked: null });
    if (p === "/courses") return reply({ items: [course], total: 1 });
    if (p.endsWith("/graph"))
      return reply({ groups: [], nodes: [], relations: [], routes: [] });
    if (p.endsWith("/professor-model")) return reply(null);
    if (p.endsWith("/insights")) {
      if (failList) {
        failList = false;
        return fail();
      }
      return reply({
        items: blank || u.searchParams.get("search") ? [] : items,
        more: false,
      });
    }
    if (p.includes("/insights/")) {
      const id = Number(p.split("/").pop());
      if (id === 2) await sleep(320);
      const body = {
        title: items[id - 1].title,
        expectation: pair("Expectation " + id),
        check: pair("Check"),
        limit: pair("Limit"),
      };
      return reply({
        ...body,
        ...review,
        previous: { ...body, expectation: pair("Earlier") },
        citations: [
          {
            kind: "class",
            id: 2,
            title: "A".repeat(400),
            quote: "Excerpt",
            locator_kind: "paragraph",
            locator_index: 9,
            material: 3,
            current: false,
          },
        ],
      });
    }
    return reply({});
  });
  const open = page.locator(".insights-trigger");
  const input = page.locator(".insight-book input");
  const action = page.locator(".insight-links button");
  const entry = page.locator(".insight-page");
  await page.goto(site + "/knowledge");
  await open.click();
  await page.getByText("What does this course expect?").waitFor();
  await page.locator(".report-toggle button").nth(1).click();
  await page.getByRole("button", { name: "Retry" }).click();
  await page.getByText("No topic notes saved yet").waitFor();
  blank = false;
  await input.fill("missing");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await entry.getByText("Expectation 1").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const mobile = page.locator(".insight-mobile");
  const rows = page.locator(".insight-index button");
  const choose = async (id) =>
    width === 390 ? mobile.selectOption(String(id)) : rows.nth(id - 1).click();
  const watching = await page.evaluateHandle(() => {
    const selectors = [
      ".insight-tools",
      ".insight-layout nav",
      ".insight-book input",
      ".insight-book nav select",
    ];
    const coords = () =>
      selectors.flatMap((k) => {
        const { x, y, width, height } = document
          .querySelector(k)
          .getBoundingClientRect();
        return [x, y, width, height];
      });
    const state = { max: 0, run: true },
      start = coords();
    function sample() {
      if (!state.run) return;
      coords().forEach(
        (n, i) => (state.max = Math.max(state.max, Math.abs(n - start[i]))),
      );
      requestAnimationFrame(sample);
    }
    sample();
    return state;
  });
  await choose(2);
  await entry.getByText("Expectation 2").waitFor();
  const overflow = await page.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll(
        ".insight-page,.insight-book,.insight-index,dialog[open]",
      ),
    ].some((e) => e.scrollWidth > e.clientWidth + 1),
  );
  assert.equal(overflow, false);
  await choose(1);
  await entry.getByText("Expectation 1").waitFor();
  await choose(2);
  await choose(3);
  await page.waitForTimeout(450);
  assert.match(await entry.innerText(), /Expectation 3/);
  const drift = await watching.evaluate((s) => {
    s.run = false;
    return s.max;
  });
  assert.ok(drift <= 1, "drift " + drift);
  await action.nth(3).click();
  await page.getByText("Earlier", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  if (width === 390) await action.first().tap();
  else await action.first().click();
  await page.getByText("Archived source").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".insight-sources").waitFor({ state: "hidden" });
  assert.ok(
    await action.first().evaluate((el) => el === document.activeElement),
    "focus after sources",
  );
  await action.nth(2).click();
  const form = page.locator(".insight-form");
  await form.locator("select").selectOption("disputed");
  await form.locator("textarea").fill("Recheck scope");
  await form.locator("button").click();
  await form.getByRole("alert").waitFor();
  assert.equal(await form.locator("textarea").inputValue(), "Recheck scope");
  await form.locator("button").click();
  await entry.getByText("Recheck scope").waitFor();
  await page.keyboard.press("Escape");
  await entry.waitFor({ state: "hidden" });
  assert.ok(
    await open.evaluate((el) => el === document.activeElement),
    "focus after close",
  );
  assert.deepEqual(errors, []);
  console.log(width, "PASS, max movement", drift);
  await page.close();
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const [width, height] of [
      [1440, 900],
      [1024, 768],
      [390, 844],
      [1920, 911],
    ])
      await test(browser, width, height);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
