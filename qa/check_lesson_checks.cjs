// Browser-only fixtures. No real course, persisted answer, or provider requests.
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
const site = process.env.SAIDTWICE_TEST_SITE || "http://127.0.0.1:5173";
const long = "VeryLongTitle".repeat(16);
const topics = ["A", long + " B", long + " C"].map((en, i) => ({
  id: i + 1,
  name: { en, zh: i ? "长".repeat(100) + i : "甲" },
  depth: "core",
  refs: ["t" + i],
  groups: [],
  levels: {},
  tested: true,
}));
const lesson = {
  day: "2026-01-10",
  version: "example",
  step: 0,
  topics,
  total: 3,
  covered: 3,
  added: 0,
  backups: 0,
  done: 0,
  pending: 3,
  due: 0,
  gaps: 0,
  seconds: 0,
  active: false,
};
const card = {
  mode: "main",
  position: 1,
  size: 3,
  level: "definition",
  kind: "choice",
  source: "knowledge",
  question: { en: "Identify the first clue.", zh: "第一条线索对应哪个词？" },
  choices: topics.map((n) => n.name),
  clues: [],
  references: 1,
  feedback: null,
};
const bank = {
  lessons: [lesson, { ...lesson, day: "2026-01-17", version: "second" }],
  batch: { count: 1, topics: 2, excerpts: 1, enabled: true, key: "preview" },
};
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const [width, height, language] of [
      [1440, 900, "bilingual"],
      [1024, 768, "zh"],
      [390, 844, "bilingual"],
      [1920, 911, "en"],
    ]) {
      const p = await browser.newPage({
        viewport: { width, height },
        reducedMotion: "reduce",
        hasTouch: width === 390,
      });
      p.setDefaultTimeout(5000);
      const errors = [],
        calls = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.addInitScript(() => {
        localStorage.setItem("saidtwice_course_id", "2");
        const signal = { topics: ["k2"], cited: ["t1"] };
        localStorage.setItem(
          "saidtwice.interest.2",
          JSON.stringify([signal, signal]),
        );
      });
      let state = "empty";
      await p.route(site + "/api/**", async (r) => {
        const req = r.request(),
          path = new URL(req.url()).pathname;
        const ok = (json) => r.fulfill({ json });
        if (path === "/api/settings") return ok({ display_language: language });
        if (path === "/api/courses")
          return ok({ items: [{ id: 2, name: "Demo notes" }], total: 1 });
        if (path.endsWith("/checks")) {
          if (state === "error")
            return r.fulfill({ status: 503, json: { detail: "Offline" } });
          return ok(state === "empty" ? { ...bank, lessons: [] } : bank);
        }
        if (path.endsWith("/checks/example")) {
          const input = req.postDataJSON();
          calls.push(input);
          if (input.action === "start") assert.equal(input.interests["2"], 2);
          if (input.action === "answer") {
            await new Promise((resolve) => setTimeout(resolve, 150));
            return ok({
              lesson: { ...bank.lessons[0], done: 1, step: 2 },
              card: {
                ...card,
                feedback: {
                  answer: input.answer,
                  correct: 0,
                  ok: true,
                  clue: { en: "First clue", zh: "第一条线索" },
                  tested: { 1: true },
                },
              },
            });
          }
          return ok({
            lesson: { ...bank.lessons[0], step: 1, active: true },
            card,
          });
        }
        if (req.method() !== "GET") errors.push(path);
        return ok({});
      });
      const reload = () => p.goto(site + "/practice");
      await reload();
      await p.locator(".learning-empty").waitFor();
      state = "error";
      await p.reload();
      await p.getByText(/Offline/).waitFor();
      state = "available";
      await p.locator("main [role=alert] button").click();
      const primary = p.locator(".check-paper .primary");
      await primary.waitFor();
      await p.evaluate(() => document.fonts.ready);
      const overflow = async () =>
        assert.deepEqual(
          await p.evaluate(() =>
            Array.from(
              document.querySelectorAll(
                "body,.check-desk,.check-paper,.check-sheet,.check-note,.check-controls,.check-register",
              ),
            )
              .filter((e) => e.scrollWidth - e.clientWidth > 1)
              .map((e) => e.className),
          ),
          [],
        );
      await overflow();
      const first = p.locator(".check-priorities button").first();
      assert.match(await first.innerText(), /Office Hours/);
      if (width === 390) await first.tap();
      else await first.press("Enter");
      await p.locator("dialog article").waitFor();
      assert.ok(
        (await p.locator("dialog article b").first().innerText()).includes(
          language === "zh" ? topics[1].name.zh : long + " B",
        ),
      );
      await overflow();
      await p.keyboard.press("Escape");
      assert.equal(
        await first.evaluate((el) => el === document.activeElement),
        true,
      );
      await p.locator(".check-register .text-action").click();
      await p.locator("dialog .primary").waitFor();
      await p.keyboard.press("Escape");
      assert.equal(calls.length, 0);
      await primary.click();
      const option = p.locator(".check-options button").first();
      await option.waitFor();
      const optionHeights = () =>
        p.locator(".check-options button").evaluateAll((buttons) =>
          buttons.map((button) => button.offsetHeight),
        );
      const heights = await optionHeights();
      await overflow();
      assert.equal(await p.locator(".check-feedback").count(), 0);
      await p.evaluate(() => {
        const row = document.querySelector(
          innerWidth <= 920 ? ".check-paper .check-top" : ".check-list button",
        );
        const top = row.getBoundingClientRect().top + scrollY;
        window.motion = [];
        function sample() {
          window.motion.push(
            Math.abs(top - row.getBoundingClientRect().top - scrollY),
          );
          if (!document.querySelector(".check-feedback"))
            requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      });
      await option.dblclick();
      await p.locator(".check-feedback").waitFor();
      assert.equal(await option.getAttribute("aria-pressed"), "true");
      assert.deepEqual(await optionHeights(), heights, "Answer rows shifted");
      assert.deepEqual(
        calls.map((input) => input.action),
        ["start", "answer"],
      );
      await overflow();
      const movement = await p.evaluate(() => Math.max(...window.motion));
      assert.ok(movement <= 1, "layout moved " + movement);
      assert.deepEqual(errors, []);
      console.log("Practice", width, "passed · anchor movement", movement);
      await p.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
