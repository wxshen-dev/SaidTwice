// Isolated fixtures. All API requests, including confirmation and analysis, are intercepted.
const assert = require("node:assert/strict");
const { chromium } = require("../frontend/node_modules/playwright-core");
const site = "http://127.0.0.1:5173";
const pair = (s) => ({ en: s, zh: s });
const facets = ["priority", "depth", "reasoning", "assessment", "grading"];
const profile = Object.fromEntries(
  facets.map((name) => [
    name,
    { summary: pair("Compare performances. ".repeat(6)), refs: [1] },
  ]),
);
profile.standards = [
  "A",
  "A".repeat(200),
  "Perform the passage",
  "Perform the passage twice",
].map((name) => ({
  skill: pair(name),
  demonstrate: pair("Play the passage."),
  boundary: pair("More detail is optional."),
  refs: [1],
  basis: "inferred",
}));
const action = profile.standards[0];
profile.standards[0] = {
  skill: action.skill,
  actions: [
    {
      ...action,
      context: pair("First recital"),
      scope_quote: "first recital",
      basis: "stated",
      refs: [2],
    },
    {
      ...action,
      context: pair("Prior audition"),
      scope_quote: "Play both passages.",
      basis: "historical",
    },
    { ...action, context: pair("Recital ".repeat(70)), basis: "practice" },
  ],
};
profile.source_use = [
  {
    role: "qualifies",
    reason: pair("This task permits a shorter response."),
    refs: [1],
  },
];

async function test(browser, width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    hasTouch: width === 390,
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(4200);
  let report = null,
    posts = 0,
    failSource = true,
    failGet = true;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(site + "/api/**", (r) => {
    const p = new URL(r.request().url()).pathname;
    const reply = (json) => r.fulfill({ json });
    const fail = () =>
      r.fulfill({ status: 503, json: { detail: "Test offline" } });
    if (p.endsWith("/professor-model") && r.request().method() === "POST") {
      posts++;
      const payload = r.request().postDataJSON();
      assert.deepEqual(payload.materials, { 3: "sample" });
      if (posts === 1) return fail();
      report = {
        ticket: payload.ticket,
        coverage: { sample: 1 },
        unresolved: [3],
        created_at: "2026-01-01",
        profile,
        stale: true,
      };
      return reply(report);
    }
    if (r.request().method() !== "GET") {
      errors.push(p);
      return r.abort();
    }
    if (p.endsWith("/settings")) return reply({ display_language: "en" });
    if (p === "/api/canvas/activity")
      return reply({ state: "off", courses: {}, unread: 0, failed: 0, revision: null, checked: null });
    if (p.endsWith("/courses"))
      return reply({ total: 1, items: [{ id: 1, name: "Rehearsal" }] });
    if (p.endsWith("/graph"))
      return reply({ groups: [], nodes: [], relations: [], routes: [] });
    if (p.endsWith("/professor-model")) {
      if (failGet) {
        failGet = false;
        return fail();
      }
      return reply(report);
    }
    if (p.endsWith("/professor-model/materials"))
      return reply({ items: [{ id: 3, title: "A".repeat(240) }], more: false });
    if (p.endsWith("/sources")) {
      if (failSource) {
        failSource = false;
        return fail();
      }
      return reply({
        2: {
          title: "Course schedule",
          material: 7,
          kind: "syllabus",
          locator_index: 2,
          locator_kind: "paragraph",
          current: true,
          quote: "For your first recital choose a short piece.",
        },
        3: {
          title: "Rehearsal",
          material: 8,
          kind: "class",
          teaching_roles: ["assessment", "unresolved"],
          locator_index: 3,
          locator_kind: "paragraph",
          current: true,
          quote: "That question was important.",
        },
        1: {
          title: "Earlier task",
          material: 3,
          kind: "sample",
          locator_index: 4,
          locator_kind: "paragraph",
          quote: "Play both passages.",
          current: false,
        },
      });
    }
    return reply({});
  });
  await page.goto(site + "/knowledge?insights=1");
  const retry = page.getByRole("button", { name: "Retry" });
  await retry.click();
  await page.getByText("What does this course expect?").waitFor();
  await page.locator(".report-build").click();
  const submit = page.locator(".report-picker footer button");
  await page.locator(".report-pick select").selectOption("sample");
  for (const answer of [
    "Escape",
    "Cancel",
    "Close",
    "Authorize once",
    "Authorize once",
  ]) {
    await submit.click();
    const approval = page.getByRole("dialog", { name: "Authorize one request?" });
    await approval.getByText(/130,000/).waitFor();
    const cancel = approval.getByRole("button", { name: "Cancel" });
    assert(await cancel.evaluate((el) => el === document.activeElement));
    if (answer === "Escape") await page.keyboard.press("Escape");
    else await approval.getByRole("button", { name: answer }).click();
    await approval.waitFor({ state: "hidden" });
    if (answer !== "Authorize once") {
      assert.equal(posts, 0);
      assert(await submit.evaluate((el) => el === document.activeElement));
    } else if (posts === 1) await page.getByText("Test offline").waitFor();
  }
  const nav = page.locator(".report-jump button");
  await nav.first().waitFor();
  assert.equal(await nav.count(), 5);
  assert.equal(posts, 2);
  await page.reload();
  await nav.nth(1).click();
  const bar = page.locator(".report-toolbar");
  const y = async () => (await bar.boundingBox()).y;
  const top = await y();
  const proof = page.locator(".report-standard .report-cite").nth(1);
  assert.equal(
    await page
      .locator(".report-standard")
      .first()
      .locator(".report-action")
      .count(),
    3,
  );
  await page.getByText("Past task", { exact: true }).waitFor();
  await page.getByText("Study inference", { exact: true }).first().waitFor();
  if (width === 390) await proof.tap();
  else await proof.click();
  await retry.click();
  await page
    .locator("blockquote", { hasText: "Play both passages." })
    .waitFor();
  assert.equal(await page.locator(".report-evidence q").count(), 0);
  await page.locator(".report-evidence select").selectOption("1.1");
  await page
    .getByText("For your first recital choose a short piece.")
    .waitFor();
  assert.equal(
    await page.locator(".report-evidence q").textContent(),
    "first recital",
  );
  assert.equal(await page.getByText("Play both passages.").count(), 0);
  await page.locator(".report-evidence select").selectOption("unresolved");
  await page.getByText("That question was important.").waitFor();
  await page.getByText(/These excerpts stayed local/).waitFor();
  await page.locator(".report-evidence select").selectOption("source0");
  await page.getByText("How this source was used").waitFor();
  await page
    .getByText("This task permits a shorter response.", { exact: true })
    .first()
    .waitFor();
  const drift = Math.abs(top - (await y()));
  assert.ok(drift <= 1, "toolbar shift " + drift);
  await page.locator(".report-toggle button").first().click();
  assert.ok(await proof.evaluate((b) => document.activeElement === b));
  assert.equal(
    await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(".report-sheet,dialog[open]"),
      ].some((e) => e.scrollWidth > e.clientWidth + 1),
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    width,
    "overview, depth, consent, failure, reload, evidence PASS, drift",
    drift,
  );
  await page.close();
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const [w, h] of [
      [1440, 900],
      [1024, 768],
      [390, 844],
      [1920, 911],
    ])
      await test(browser, w, h);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
