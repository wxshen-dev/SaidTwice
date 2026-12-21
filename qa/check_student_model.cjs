// Synthetic course. Intercept all requests including analysis and local preview.
const assert = require("node:assert/strict");
const { chromium } = require("../frontend/node_modules/playwright-core");
const site = "http://127.0.0.1:5173";
const prefix = "Performance".repeat(18);
const names = ["A", prefix + " A", prefix + " B", "相似名称".repeat(50)];
const items = names.map((title, i) => ({
  key: "work-" + i,
  title,
  score: 2,
  total: 5,
  revision: 1,
}));
const pair = (en) => ({ en, zh: "独立比较两段演奏" });
const skills = names.map((name, i) => ({
  skill: pair(name),
  status: ["developing", "mixed", "meets", "unknown"][i],
  target: 3,
  shown: i === 3 ? 0 : 3,
  expectation: pair("Identify changes in tempo."),
  observation: pair("You described the ending."),
  next_step: pair("Compare two new recordings."),
  concept: 0,
  refs: [1],
}));
const corrections = [names[1], names[2]].map((name, paragraph) => ({
  skill: pair(name),
  observation: pair("Check the ending."),
  next_step: pair("Listen to the ending again."),
  concept: 0,
  refs: [1],
  part: "7",
  paragraph,
}));
const packet = {
  records: {
    1: {
      kind: "canvas",
      title: names[2],
      response: "A change of pace.",
      part: "7",
      feedback: "Check the ending.\r\nRevisit the tempo.",
    },
  },
  standards: [],
  concepts: {},
  links: [],
};
async function check(browser, width, height) {
  const p = await browser.newPage({
    viewport: { width, height },
    hasTouch: width === 390,
    reducedMotion: width === 1440 ? "no-preference" : "reduce",
  });
  const $ = (s) => p.locator(s);
  let reads = 0,
    sourceReads = 0,
    posts = 0,
    review = null;
  const errors = [];
  p.setDefaultTimeout(5200);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(site + "/api/**", async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname;
    const reply = (json) => r.fulfill({ json });
    const fail = () => r.fulfill({ status: 503, json: { detail: "Offline" } });
    if (path.endsWith("/student-model/preview")) {
      assert.deepEqual(req.postDataJSON(), { items: ["work-0"] });
      return reply({ digest: "d".repeat(64), packet });
    }
    if (path.endsWith("/student-model")) {
      if (req.method() === "POST") {
        posts++;
        const body = req.postDataJSON();
        assert(body.permitted && body.digest === "d".repeat(64));
        if (posts === 1) return fail();
        review = {
          ticket: body.ticket,
          items: body.items,
          created_at: "2026-10-01",
          skills,
          corrections,
          origin: "codex_cli",
          changed: true,
        };
      } else if (++reads === 1) return fail();
      return reply({
        review,
        items: reads === 2 ? [] : items,
        teacher: "missing",
        enabled: true,
        concepts: 0,
      });
    }
    if (req.method() !== "GET") {
      errors.push(path);
      return r.abort();
    }
    if (path.endsWith("/sources"))
      return ++sourceReads === 1 ? fail() : reply(packet.records);
    if (path.endsWith("/courses"))
      return reply({ total: 1, items: [{ id: 1, name: names[3] }] });
    if (path.endsWith("/settings"))
      return reply({ display_language: width === 1024 ? "bilingual" : "en" });
    if (path.endsWith("/graph"))
      return reply({ groups: [], nodes: [], relations: [], routes: [] });
    return reply({});
  });
  const checkWidth = async () =>
    assert(
      await p.evaluate(() =>
        [
          ...document.querySelectorAll(
            "dialog[open],.student-layout,.student-book,.student-scroll,.student-choice",
          ),
        ].every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
    );
  await p.goto(site + "/knowledge?student=1");
  await $(".student-book [role=alert] button").click();
  await $(".insight-empty a").waitFor();
  await p.keyboard.press("Escape");
  await $(".student-trigger").click();
  await $(".student-choice").first().waitFor();
  await checkWidth();
  await $(".student-choice .full-name button").first().click();
  await p.keyboard.press("Escape");
  await $(".student-choice input").first().check();
  const submit = $(".student-picker .primary");
  await submit.click();
  await $(".student-grant").waitFor();
  assert(await submit.isDisabled());
  await $(".student-raw").click();
  await $(".student-evidence pre").waitFor();
  await p.keyboard.press("Escape");
  for (const run of [1, 2]) {
    await $(".student-grant input").check();
    await submit.click();
    if (run === 1) {
      await $(".student-picker [role=alert]").waitFor();
      assert(await submit.isDisabled());
    }
  }
  await $(".student-layout").waitFor();
  await checkWidth();
  const bounds = () =>
    p.evaluate(() =>
      [
        ".student-layout",
        ".student-layout nav",
        ".student-layout article",
      ].flatMap((s) => {
        let r = document.querySelector(s).getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      }),
    );
  const before = await bounds();
  const choose = async (i) => {
    if (width === 390)
      await $(".student-layout select").selectOption(String(i));
    else await $(".student-layout nav button").nth(i).click();
    await checkWidth();
  };
  assert.equal(await $(".student-layout nav button").count(), 6);
  assert.match(await $(".student-mark").innerText(), /Grader feedback · Q7/);
  assert(
    !(await $(".student-layout article")
      .innerText()
      .then((text) => text.includes("Demonstrated"))),
  );
  for (const i of [1, 3, 5, 0]) await choose(i);
  const shift = Math.max(
    ...(await bounds()).map((v, i) => Math.abs(v - before[i])),
  );
  assert(shift <= 1);
  const proof = $(".student-layout article button").first();
  for (const [i, highlight] of [
    "Check the ending.",
    "Revisit the tempo.",
    "",
  ].entries()) {
    await choose(i);
    await proof.click();
    if (i === 0) await $(".student-evidence [role=alert] button").click();
    await $(".student-evidence h4").waitFor();
    const marks = $(".student-evidence mark");
    if (highlight) assert.equal((await marks.innerText()).trim(), highlight);
    else assert.equal(await marks.count(), 0);
    await checkWidth();
    await p.keyboard.press("Escape");
    await $(".student-evidence").waitFor({ state: "hidden" });
    assert(await proof.evaluate((b) => document.activeElement === b));
  }
  assert.match(await $(".student-mark").innerText(), /Needs work/);
  await p.reload();
  await $(".student-layout").waitFor();
  assert.equal(await $(".student-layout nav button").count(), 6);
  assert.equal(posts, 2);
  assert.equal(sourceReads, 2); // One failed read, then the same snapshot for all findings.
  assert.deepEqual(errors, []);
  console.log(width, "pass", shift);
  await p.close();
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
      [1024, 768],
      [1920, 911],
    ])
      await check(browser, w, h);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
