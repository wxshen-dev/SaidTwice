// All HTTP API calls intercepted. No account, model, or local course required.
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
const site = process.env.SAIDTWICE_TEST_SITE || "http://127.0.0.1:5173";
const long = "A".repeat(55);
const item = {
  id: "sample",
  name: long,
  title: long.repeat(4),
  material: 2,
  location: 7,
  pdf: true,
  kind: "reading",
  text: "Change only one condition.",
};
const overview = {
  enabled: true,
  cli: true,
  search: true,
  available: 1,
  topics: [
    ["I", "一"],
    [long + " A", "一".repeat(45)],
    [long + " B", "二"],
  ],
};
const answer = {
  title: "A comparison",
  paragraphs: [
    {
      kind: "reading",
      sources: ["sample"],
      heading: "",
      text: "Hold the other conditions steady.",
    },
    {
      kind: "example",
      heading: "",
      text: "Imagine two similar rooms.",
      sources: [],
    },
  ],
  learning: {
    focus: "What to change",
    approach: "Compare two rooms",
    open: "",
  },
  suggestions: ["Can both conditions change?"],
};
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await browser.newPage({ reducedMotion: "reduce" });
    const errors = [],
      sent = [];
    let pageState = "ready";
    let searchFailure = true;
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(6000);
    await p.route(site + "/api/**", async (route) => {
      const req = route.request(),
        url = new URL(req.url()).pathname.slice(4);
      const respond = (json) => route.fulfill({ json });
      if (url === "/settings") return respond({ display_language: "en" });
      if (url === "/courses")
        return respond({
          items: [
            { id: 1, name: long.repeat(3) },
            { id: 2, name: "B" },
          ],
          total: 2,
        });
      if (url.endsWith("/office-hours")) {
        if (pageState === "fail")
          return route.fulfill({ status: 503, body: "error" });
        return respond(
          pageState === "ready"
            ? overview
            : { ...overview, topics: [], available: 0 },
        );
      }
      if (url.endsWith("/sources")) {
        if (searchFailure) return route.fulfill({ status: 503, json: {} });
        return respond({ items: [item], total: 1 });
      }
      if (url.endsWith("/ask")) {
        const post = req.postDataJSON();
        sent.push(post);
        const events = [
          { type: "ready" },
          {
            type: "sources",
            items: [item],
            mode: post.history.length ? "same" : "standalone",
            topics: ["k2"],
          },
          { type: "parts", paragraphs: answer.paragraphs },
          {
            type: "done",
            answer,
            nextKey: "a".repeat(48),
            historyText: answer.paragraphs[0].text,
            profile: { sentSources: ["sample"], reusedSources: [], depth: 1 },
          },
        ];
        return route.fulfill({
          contentType: "application/x-ndjson",
          body: events.map((e) => JSON.stringify(e) + "\n").join(""),
        });
      }
      return respond({ items: [], total: 0 });
    });
    await p.addInitScript(() =>
      localStorage.setItem(
        "saidtwice_course_id",
        localStorage.getItem("saidtwice_course_id") || "1",
      ),
    );
    const box = p.locator(".oh-compose textarea"),
      send = p.locator(".oh-compose [type=submit]");
    const overflow = async () =>
      assert.deepEqual(
        await p.evaluate(() =>
          [
            ...document.querySelectorAll(
              "body,.office-hours,.oh-box,.oh-start,.oh-start>div,.oh-start button,.oh-center,.oh-answer,.oh-prose,.oh-refs,.oh-log,.oh-scroll,.oh-sheet,.oh-controls",
            ),
          ]
            .filter(
              (el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1,
            )
            .map(
              (el) =>
                el.className + " " + el.scrollWidth + "/" + el.clientWidth,
            ),
        ),
        [],
      );
    await p.goto(site + "/office-hours");
    await p.locator(".oh-start button").last().waitFor();
    await p.evaluate(() => document.fonts.ready);
    for (const [width, height] of [
      [1440, 900],
      [1024, 768],
      [1920, 911],
      [390, 844],
    ]) {
      await p.setViewportSize({ width, height });
      await overflow();
    }
    await box.fill("Question\n".repeat(60));
    const edge = box.locator("..").locator(".field-edge");
    await edge.waitFor();
    const outline = () => edge.locator("path").nth(1).getAttribute("d");
    const before = await outline();
    assert(before);
    assert(await box.evaluate((el) => el.scrollHeight > el.clientHeight));
    await box.evaluate((el) => { el.scrollTop = 0; });
    assert.equal(await outline(), before);
    assert.equal(await edge.evaluate((el) => getComputedStyle(el).pointerEvents), "none");
    await box.fill("");
    await p.locator(".oh-start button").first().click();
    assert.equal(sent.length, 0);
    await send.click();
    await p.locator(".oh-answer footer button").waitFor();
    await overflow();
    // The sheet must remain mounted until its own slide ends, even if the
    // action changes the draft or switches to a different conversation.
    const sheet = p.locator(".oh-sheet");
    async function slideOut(action) {
      await sheet.evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((a) => a.finished));
        window.exitComplete = false;
        el.addEventListener("transitionend", (event) => {
          if (event.target === el && event.propertyName === "translate" &&
              el.hasAttribute("data-closing")) window.exitComplete = true;
        });
      });
      await action();
      await sheet.waitFor({ state: "detached" });
      assert.equal(await p.evaluate(() => window.exitComplete), true);
    }
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await p.locator(".oh-browse").click();
    const retry = sheet.locator('[role="alert"] button');
    await retry.waitFor();
    searchFailure = false;
    await retry.click();
    const result = sheet.locator(".oh-result").first();
    await result.waitFor();
    assert.ok(await sheet.locator("input[type=search]").evaluate(
      (input) => document.activeElement === input,
    ));
    await result.click();
    const original = sheet.locator(".oh-original");
    await original.evaluate(async (node) => {
      await Promise.all(node.getAnimations().map((animation) => animation.finished));
      node.addEventListener("transitionrun", (event) => {
        if (event.target === node && event.propertyName === "translate")
          window.coveredListIsInert = node.previousElementSibling.inert;
      });
    });
    await p.keyboard.press("Escape");
    await original.waitFor({ state: "detached" });
    assert.equal(await p.evaluate(() => window.coveredListIsInert), true);
    assert.ok(await result.evaluate((row) => document.activeElement === row));
    await slideOut(() => p.keyboard.press("Escape"));
    const source = p.locator(".oh-refs button").first();
    await source.click();
    assert.match(
      await p.locator(".oh-original a").getAttribute("href"),
      /\/materials\/2\/original#page=7$/,
    );
    await overflow();
    await slideOut(() => p.keyboard.press("Escape"));
    await source.click();
    await slideOut(() => p.locator(".oh-original .primary").click());
    await p.locator(".oh-attach > button").click();
    await p.locator(".oh-attach").waitFor({ state: "detached" });
    await p.setViewportSize({ width: 1440, height: 900 });
    await source.click();
    await slideOut(() => p.mouse.click(20, 200));
    await p.setViewportSize({ width: 390, height: 844 });
    const prose = p.locator(".oh-prose").first();
    await prose.focus();
    await p.keyboard.press("Alt+Enter");
    assert.equal(sent.length, 1);
    await send.click();
    await p.locator(".oh-answer footer button").nth(1).waitFor();
    const signals = await p.evaluate(() =>
      JSON.parse(localStorage.getItem("saidtwice.interest.1")),
    );
    assert.deepEqual(
      signals,
      Array(2).fill({ topics: ["k2"], cited: ["sample"] }),
    );
    assert.equal(sent[1].focus, answer.paragraphs[0].text);
    assert.deepEqual(sent[1].focus_refs, ["sample"]);
    assert.deepEqual(sent[1].history[0].note, answer.learning);
    await p.locator(".oh-answer footer button").last().click();
    await slideOut(() => p.getByText("Clarify where I’m stuck").click());
    assert.ok((await box.inputValue()).includes(answer.learning.focus));
    assert.equal(sent.length, 2);
    await box.fill("Here is my explanation");
    await p.locator(".oh-actions button").last().click();
    assert.equal(await box.inputValue(), "");
    await p.locator(".oh-actions button").first().click();
    await slideOut(() => p.locator(".oh-result").first().click());
    await p.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await box.inputValue(), "Here is my explanation");
    await p.reload();
    await p.locator(".oh-turn").nth(1).waitFor();
    assert.ok(
      !(await p.evaluate(() =>
        JSON.stringify(sessionStorage).includes("a".repeat(48)),
      )),
    );
    await p.locator(".oh-follow button").last().click();
    await p.locator(".oh-controls input[type=checkbox]").check();
    await send.click();
    await p.locator(".oh-answer footer button").nth(2).waitFor();
    assert.equal(sent[2].key, null);
    assert.deepEqual(sent[2].history, []);
    await p.evaluate(() => localStorage.setItem("saidtwice_course_id", "2"));
    pageState = "empty";
    await p.reload();
    await p.getByText("No usable text yet.", { exact: false }).waitFor();
    assert.equal(await p.locator(".oh-turn").count(), 0);
    assert.ok(await send.isDisabled());
    pageState = "fail";
    await p.reload();
    await p.locator("#oh-consent [role=alert]").waitFor();
    pageState = "ready";
    await p.getByText("Retry", { exact: true }).click();
    await p.locator(".oh-start button").first().waitFor();
    assert.equal(sent.length, 3);
    assert.deepEqual(errors, []);
    console.log(
      "Office Hours OK — four sizes, long labels, keyboard, PDF, correction, drafts, reset, reload, scope, empty and retry.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
