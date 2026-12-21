// All API responses are local synthetic fixtures. No class content or providers.
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
const url = "http://127.0.0.1:5173";
const sizes = [
  [1440, 900],
  [1024, 768],
  [390, 844],
  [1920, 911],
];
function fixture(count, groupCount = 7) {
  const groups = Array.from(
    { length: Math.min(count, groupCount) },
    (_, i) => ({
      id: i + 1,
      title: i ? "Theme " + i : "A" + "long".repeat(45),
    }),
  );
  const nodes = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    group_id: groups[i % groups.length].id,
    title:
      i === 0 ? "A" : i === 1 ? "Z".repeat(220) : "Common prefix · Method " + i,
    evidence_level:
      i % 5 === 0 ? "E3" : i % 3 === 0 ? "E2" : i === 2 ? "E1" : "E0",
    assessment_scope: "unknown",
    summary: "An example for layout testing.",
    provenance: "student",
    signal:
      i === 1
        ? {
            signal_type: "exam_related",
            evidence_level: "E0",
            title: "Explain the difference",
            quote: "Sample",
            verification: count === 100 ? "verified" : "unverified",
            rationale: "Distinguish the two cases.",
            source_title: "Sample source",
          }
        : null,
  }));
  const relations = nodes.slice(1).map((n, i) => ({
    id: i + 1,
    source_id: i + 1,
    target_id: i + 2,
    label: "Leads to",
  }));
  const routes = count
    ? [
        {
          id: 1,
          title: "How does one change lead to another?",
          steps: nodes.slice(0, 4).map((n) => ({ id: n.id, concept_id: n.id })),
        },
      ]
    : [];
  return { groups, nodes, relations, routes, truncated: {} };
}
async function checkActions(page) {
  const toolbar = page.locator(".graph-heading-actions");
  const actions = toolbar.locator(":scope > :is(button, a)");
  const metrics = await actions.evaluateAll(async (items) => {
    await document.fonts.ready;
    return items.map((item) => {
      const style = getComputedStyle(item);
      const rect = item.getBoundingClientRect();
      return {
        height: rect.height,
        expected: parseFloat(style.getPropertyValue("--button-height")),
        font: style.font,
        row: Math.round(rect.top),
        fits: item.scrollWidth <= item.clientWidth + 1 && rect.right <= innerWidth,
      };
    });
  });
  assert.equal(metrics.length, 6);
  assert.equal(await toolbar.locator(":scope > .primary").count(), 1);
  for (const m of metrics) {
    assert.equal(m.height, m.expected);
    assert.equal(m.font, metrics[0].font);
    assert(m.fits);
  }
  const rows = new Set(metrics.map((m) => m.row));
  assert.equal(rows.size, page.viewportSize().width <= 390 ? 3 : 1);
}

// Sample the real CSS transition at fixed positions, even on slow test hosts.
async function checkReaderSlide(page, root) {
  const check = async (trigger, opening) => {
    const motion = await trigger.evaluate(async (button) => {
      button.click();
      await Promise.resolve();
      const pane = document.querySelector(".week-sheet");
      const slide = pane?.getAnimations().find(
        (a) => a instanceof CSSTransition && a.transitionProperty === "translate",
      );
      if (!slide) return null;
      slide.pause();
      const positions = [0, 0.5, 1].map((fraction) => {
        slide.currentTime = slide.effect.getTiming().duration * fraction;
        const rect = pane.getBoundingClientRect();
        return [rect.x, rect.y];
      });
      const inert = pane.inert;
      slide.finish();
      return { inert, positions };
    });
    assert.ok(motion, "The weekly reader must slide in both directions");
    assert.equal(motion.inert, !opening);
    const [start, middle, end] = motion.positions;
    const axis = page.viewportSize().width === 390 ? 1 : 0;
    assert.ok((middle[axis] - start[axis]) * (end[axis] - middle[axis]) > 0);
    assert.equal(end[1 - axis], start[1 - axis]);
  };
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await check(root, true);
  await check(page.locator(".week-sheet header button").first(), false);
  await page.locator(".week-sheet").waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement.id === "map-concept-2");
  await page.emulateMedia({ reducedMotion: "reduce" });
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      reducedMotion: "reduce",
      hasTouch: true,
    });
    page.setDefaultTimeout(5000);
    let data,
      mode = "en",
      paginated = false;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(url + "/api/**", (r) => {
      const path = new URL(r.request().url()).pathname.slice(4);
      const reply = (json) => r.fulfill({ json });
      if (r.request().method() !== "GET") throw Error("Unexpected write");
      if (path === "/canvas/activity") return reply({state:"off",courses:{},unread:0,failed:0,revision:null,checked:null});
      if (path === "/settings") return reply({ display_language: mode });
      if (path === "/courses")
        return reply({
          items: [{ id: 1, name: "Atlas test" }],
          total: paginated ? 2 : 1,
        });
      if (path === "/courses/208")
        return reply({ id: 208, name: "Motion lab" });
      if (paginated && !path.startsWith("/courses/208/")) errors.push(path);
      if (path.endsWith("/graph")) return reply(data);
      if (path.endsWith("/evidence")) return reply({ items: [], total: 0 });
      if (path.endsWith("/map-labels")) return reply({ A: { zh: "主题甲" } });
      if (path.includes("/concepts/"))
        return reply({
          ...data.nodes[Number(path.split("/").pop()) - 1],
          translations: {},
          explanation_parts: [],
        });
      return reply({});
    });
    const atlas = page.locator(".course-atlas"),
      screen = page.locator(".screen-toggle");
    const camera = () =>
      atlas.evaluate((el) => [
        el.scrollLeft,
        el.scrollTop,
        document.querySelector(".zoom-tools output").textContent,
      ]);
    const check = async () => {
      await page.waitForTimeout(120);
      const geometry = await page.evaluate(() => {
        const labels = Array.from(document.querySelectorAll(".atlas-name")).map(
          (el) => el.getBoundingClientRect(),
        );
        const hits = labels.some((r, i) =>
          labels
            .slice(i + 1)
            .some(
              (b) =>
                b.right > r.left + 1 &&
                b.left < r.right - 1 &&
                b.bottom > r.top + 1 &&
                b.top < r.bottom - 1,
            ),
        );
        const b = document
          .querySelector(".screen-toggle")
          .getBoundingClientRect();
        return [
          document.documentElement.scrollWidth <= innerWidth,
          !hits,
          b.right <= innerWidth,
          b.bottom <= innerHeight + 1,
        ];
      });
      assert.deepEqual(geometry, [true, true, true, true]);
    };
    for (const n of [10, 100]) {
      data = fixture(n);
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.goto(url + "/knowledge");
        await atlas.waitFor();
        assert.equal(await page.locator(".graph-node").count(), n);
        await checkActions(page);
        assert.match(
          await page.locator("#map-concept-2").getAttribute("aria-label"),
          /Exam lead/,
        );
        await check();
        const surface = page.locator(".atlas-surface");
        assert.doesNotMatch(await surface.textContent(), /[★☆]/);
        // The evidence-only atlas has its own key, with no unmatched depth icons.
        assert.equal(await surface.locator(".review-mark").count(), 0);
        const diameters = await surface.evaluate((el) =>
          ["E3", "E2", "E1"].map(
            (k) =>
              el
                .querySelector(".graph-node [data-emphasis=" + k + "]")
                .getBoundingClientRect().width,
          ),
        );
        assert.ok(
          diameters[0] >= diameters[1] * 1.6 &&
            diameters[1] >= diameters[2] * 1.4,
        );
        assert.equal(
          await page
            .locator("#map-concept-2 i")
            .evaluate((el) => getComputedStyle(el).borderStyle),
          "dashed",
        );
        await page.locator(".atlas-key button").first().click();
        assert.equal(
          await page.locator(".graph-node:not(.dim)").count(),
          n / 5,
        );
        await page.locator(".atlas-key button").first().click();
        await page.getByRole("button", { name: "Zoom in" }).click();
        await atlas.evaluate((el) => el.scrollTo(41, 74));
        const before = await camera();
        await screen.click();
        await page.locator(".map-screen").waitFor();
        await check();
        await page
          .locator(".atlas-questions select")
          .selectOption({ index: 1 });
        assert.equal(await page.locator(".graph-node sup").count(), 4);
        await page
          .locator(".atlas-questions select")
          .selectOption({ index: 0 });
        await screen.click();
        await page.locator(".map-screen").waitFor({ state: "detached" });
        await page.waitForTimeout(160);
        assert.deepEqual(await camera(), before);
        const node = page.locator("#map-concept-2");
        await screen.click();
        await page.locator(".map-screen").waitFor();
        await page.getByRole("tab", { name: "Outline" }).click();
        await page.getByRole("tab", { name: "Map", exact: true }).click();
        await node.click();
        await page.locator(".screen-exit").click();
        await page.locator(".map-screen").waitFor({ state: "detached" });
        await page.getByRole("button", { name: "Back to map" }).click();
        await page.waitForTimeout(200);
        assert.deepEqual(await camera(), before);
        await page.locator("#map-concept-1").click();
        await page.locator(".concept-stars").waitFor();
        assert.equal(await page.locator(".concept-stars svg[data-filled]").count(), 3);
        await page.getByRole("button", { name: "Back to map" }).click();
        await node.scrollIntoViewIfNeeded();
        const last = await camera();
        await node.hover();
        assert.equal(await page.locator(".focus-anchor").count(), 0);
        await node.press("Enter");
        await page.locator(".course-evidence").waitFor();
        assert.equal(await page.locator(".concept-stars svg").count(), 3);
        assert.equal(await page.locator(".concept-stars svg[data-filled]").count(), 0);
        await page.locator(".focus-links button").first().click();
        assert.equal(
          (await page.locator(".focus-anchor strong").innerText()).length,
          220,
        );
        await page.keyboard.press("Escape");
        await page.locator("#map-concept-2.selected:focus").waitFor();
        assert.deepEqual(await camera(), last);
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
        );
        console.log(width, n, "OK");
      }
    }
    // On small screens the two-column toolbar must leave nested dialogs alone.
    await page.setViewportSize({ width: 320, height: 844 });
    await checkActions(page);
    // A focus ring on a clipped sliver is not a usable keyboard target.
    const legend = page.locator(".atlas-key button:visible");
    await legend.first().focus();
    for (let i = 0; i < await legend.count(); i++) {
      if (i) await page.keyboard.press("Tab");
      assert.ok(await legend.nth(i).evaluate((button) => {
        const view = button.closest(".atlas-key").getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        return document.activeElement === button &&
          rect.left >= view.left - 1 && rect.right <= view.right + 1;
      }));
    }
    await page.getByRole("button", { name: "Edit map", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit map" });
    await editor.waitFor();
    const heights = await editor
      .locator("header > button")
      .evaluateAll((buttons) => buttons.map((button) => button.offsetHeight));
    assert.equal(heights.length, 4);
    assert.equal(new Set(heights).size, 1);
    assert.equal(await editor.locator('[aria-pressed="true"]').count(), 1);
    const title = editor.getByRole("textbox", { name: "New group title" });
    await title.fill("A".repeat(200));
    const target = editor.getByRole("combobox", { name: "Target concept" });
    await target.click();
    // The long, unbroken fixture name must not widen the native popup.
    if (await page.evaluate(() => CSS.supports("appearance", "base-select"))) {
      await page.waitForSelector(".map-tools select:open");
      const inBounds = await target.evaluate((select) => {
        const dialog = select.closest("dialog").getBoundingClientRect();
        return Array.from(select.options).every((option) => {
          const { width, left, right } = option.getBoundingClientRect();
          return width > 0 && left >= dialog.left && right <= dialog.right + 1;
        });
      });
      assert(inBounds, "Select popup must stay within the edit dialog");
    }
    await page.keyboard.press("Escape");
    assert(await editor.isVisible());
    await target.selectOption({ index: 1 });
    assert.equal(await title.inputValue(), "A".repeat(200));
    const editorTabs = editor.locator("header > [aria-pressed]");
    await editorTabs.first().press("ArrowRight");
    assert.equal(await editorTabs.nth(1).getAttribute("aria-pressed"), "true");
    await editorTabs.nth(1).press("Home");
    assert.equal(await title.inputValue(), "A".repeat(200));
    await page.keyboard.press("Escape");
    await editor.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 390, height: 844 });
    for (mode of ["zh", "bilingual"]) {
      await page.goto(url + "/knowledge");
      await atlas.waitFor();
      await checkActions(page);
      await check();
      assert.match(
        await page.locator("#map-concept-1").getAttribute("aria-label"),
        /主题甲/,
      );
    }
    mode = "en";
    data = fixture(12);
    const pair = (en) => ({ en, zh: "临时示例" });
    const node = data.nodes[1];
    node.guide = {
      depth: "exam",
      basis: "assessment",
      reason: pair("Use the distinction in a fresh situation."),
    };
    node.study_guide = {
      ...node.guide,
      class_case: pair("The class compared two samples."),
      scenario: pair("Compare the two observation sites."),
      reasoning: pair("Consider selection."),
      exercise: {
        mode: "choice",
        correct: 1,
        prompt: pair("Which one is representative?"),
        options: [
          { label: pair("A"), feedback: pair("Check the sampling frame.") },
          { label: pair("B"), feedback: pair("The frame matches.") },
        ],
      },
    };
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 850 });
      await page.goto(url + "/knowledge");
      await page.locator('.open-review[data-tier="exam"]').click();
      assert.doesNotMatch(
        await page.locator(".review-scroll").innerText(),
        /Sample/,
      );
      const row = page
        .locator(".review-scroll article")
        .filter({ hasText: "fresh situation" });
      await row.getByRole("button", { name: "Sources" }).click();
      await page.locator(".review-quote").waitFor();
      await page.keyboard.press("Escape");
      await row.locator("button.primary").click();
      await page.locator(".guided-exercise").waitFor();
      assert.doesNotMatch(
        await page.locator(".graph-inspector").innerText(),
        /Sample/,
      );
      await page.locator(".original-trigger").click();
      assert.match(await page.locator(".review-quote").innerText(), /Sample/);
      await page.keyboard.press("Escape");
      const choices = page.getByRole("radiogroup").getByRole("radio");
      await choices.first().check();
      assert(await choices.first().isChecked());
      assert.match(
        await page.locator(".guide-response").innerText(),
        /Try|Think again/,
      );
      const size = await page
        .locator(".guide-response")
        .evaluate((el) => el.clientHeight);
      await choices.first().press("ArrowLeft");
      assert(await choices.last().isChecked());
      assert(!(await choices.first().isChecked()));
      assert.match(
        await page.locator(".guide-response").innerText(),
        /Correct/,
      );
      assert.equal(
        await page.locator(".guide-response").evaluate((el) => el.clientHeight),
        size,
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.keyboard.press("Escape");
      await atlas.waitFor();
    }
    // Week navigation must never replace the graph with a newly centered mini-map.
    data.weeks = [
      { day: "2025-12-22", ids: [1, 2, 3, 4] },
      { day: "2026-01-05", ids: [2, 3, 5] },
    ];
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 850 });
      await page.goto(url + "/knowledge");
      const days = page.locator(".week-nav button[aria-pressed]");
      await days.first().waitFor();
      assert.equal(await days.count(), 3);
      assert.match(await days.nth(1).innerText(), /2025/);
      await days.nth(1).click();
      assert.equal(await page.locator(".graph-node").count(), 4);
      // Review controls, concepts and key must agree even for unverified leads.
      const marks = await page.locator(".by-week").evaluate((map) => {
        const signature = (el) => [
          el.innerHTML,
          getComputedStyle(el).color,
          getComputedStyle(el).backgroundImage,
          getComputedStyle(el).width,
          getComputedStyle(el).height,
        ];
        return ["exam", "core"].map((depth) => {
          const button = map.querySelector(
            `.open-review[data-tier="${depth}"]`,
          );
          const key = map.querySelector(`.week-legend [data-depth="${depth}"]`);
          const cards = map.querySelectorAll(
            `.graph-node[data-depth="${depth}"]`,
          );
          return {
            mark: signature(button.querySelector(".review-mark")),
            key: signature(key),
            nodes: Array.from(cards, (card) =>
              signature(card.querySelector(".review-mark")),
            ),
            top: button.getBoundingClientRect().top,
          };
        });
      });
      assert.equal(marks[0].top, marks[1].top);
      assert.notEqual(marks[0].mark[0], marks[1].mark[0]);
      assert.notEqual(marks[0].mark[1], marks[1].mark[1]);
      for (const { mark, key, nodes } of marks) {
        assert.deepEqual(mark, key);
        assert.ok(nodes.length);
        for (const node of nodes) assert.deepEqual(node, mark);
      }
      // Paper stays neutral. Only the text carries the review color.
      const paper = await page.locator(".graph-node").evaluateAll((cards) =>
        cards.map((card) => ({
          depth: card.dataset.depth,
          face: getComputedStyle(card).background,
          marker: getComputedStyle(card.querySelector(".note-lines strong"))
            .backgroundImage,
        })),
      );
      assert.equal(new Set(paper.map((card) => card.face)).size, 1);
      const fills = ["exam", "core"].map(
        (depth) => paper.find((card) => card.depth === depth).marker,
      );
      assert.notEqual(fills[0], fills[1]);
      assert.ok(fills.every((value) => value !== "none"));
      assert.ok(
        paper
          .filter((card) => card.depth === "brief")
          .every((card) => card.marker === "none"),
      );
      // Dragging a card must pan both axes without opening it, even at fit.
      await page.waitForTimeout(180);
      const beforeDrag = await camera();
      const first = await page.locator(".graph-node").first().boundingBox();
      const x = first.x + first.width / 2,
        y = first.y + first.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 42, y + 31, { steps: 4 });
      const moved = await camera();
      assert.deepEqual(moved, [
        beforeDrag[0] - 42,
        beforeDrag[1] - 31,
        beforeDrag[2],
      ]);
      await page.mouse.move(x - 20, y - 15, { steps: 4 });
      assert.deepEqual(await camera(), [
        beforeDrag[0] + 20,
        beforeDrag[1] + 15,
        beforeDrag[2],
      ]);
      await page.mouse.move(x, y);
      await page.mouse.up();
      assert.deepEqual(await camera(), beforeDrag);
      assert.equal(await page.locator(".week-sheet").count(), 0);
      const root = page.locator("#map-concept-2");
      await root.hover();
      assert.equal(await page.locator(".week-sheet").count(), 0);
      // Playwright scrolls partially visible cards into view before hovering.
      const beforeReading = await camera();
      await root.click();
      await page.locator(".week-sheet .guided-exercise").waitFor();
      const selected = await root.evaluate((card) => ({
        pin: card.querySelector(".review-mark").getBoundingClientRect().right,
        ring: card.querySelector(".selection-ring").getBoundingClientRect()
          .left,
        face: getComputedStyle(card).background,
      }));
      assert.ok(
        selected.pin < selected.ring,
        "A selected title must clear its pin",
      );
      assert.notEqual(selected.face, paper[0].face);
      assert.equal(await page.locator(".graph-node.selected").count(), 1);
      assert.ok(
        await page
          .locator(".graph-node:not(.selected)")
          .evaluateAll(
            (cards, face) =>
              cards.every((card) => getComputedStyle(card).background === face),
            paper[0].face,
          ),
      );
      const position = await root.boundingBox();
      const title = page.locator(".week-reading h2 .full-name");
      await title.locator("button[popovertarget]").first().press("Enter");
      const full = title.locator(":popover-open");
      assert.equal((await full.innerText()).trim(), data.nodes[1].title);
      await page.keyboard.press("Escape");
      assert.equal(await full.count(), 0);
      const pane = await page.locator(".week-sheet").boundingBox();
      assert.ok(
        position.x + position.width <= pane.x ||
          position.x >= pane.x + pane.width ||
          position.y + position.height <= pane.y,
      );
      await page.locator(".lesson-links:last-child button").first().click();
      assert.deepEqual(await root.boundingBox(), position);
      await page.locator(".week-return").click();
      await page
        .locator(".lesson-links")
        .first()
        .locator("button")
        .last()
        .click();
      assert.equal(await page.locator(".graph-node").count(), 3);
      await page.locator(".week-sheet header button").first().click();
      assert.equal(await days.nth(1).getAttribute("aria-pressed"), "true");
      assert.deepEqual(await root.boundingBox(), position);
      // Focus has an independent camera. Pan from a card, wheel at its center,
      // then inspect a neighbor without moving the view or changing the anchor.
      const cx = position.x + position.width / 2;
      const cy = position.y + position.height / 2;
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 24, cy + 18, { steps: 4 });
      await page.mouse.up();
      const afterPan = await root.boundingBox();
      assert.ok(Math.abs(afterPan.x - position.x - 24) < 1);
      assert.ok(Math.abs(afterPan.y - position.y - 18) < 1);
      await page.mouse.wheel(0, -200);
      await page.waitForFunction(
        (width) =>
          document.querySelector(".graph-node.selected").getBoundingClientRect()
            .width > width,
        position.width,
      );
      const enlarged = await root.boundingBox();
      assert.ok(Math.abs(enlarged.x + enlarged.width / 2 - cx - 24) < 1);
      assert.ok(Math.abs(enlarged.y + enlarged.height / 2 - cy - 18) < 1);
      await page.locator(".lesson-links:last-child button").first().click();
      assert.deepEqual(await root.boundingBox(), enlarged);
      assert.equal(
        await root.evaluate((n) => n.classList.contains("selected")),
        true,
      );
      const controls = page.locator(".zoom-tools");
      await controls.getByLabel("Zoom in").click();
      assert.ok((await root.boundingBox()).width > enlarged.width);
      await controls.getByLabel("Zoom out").click();
      assert.ok(
        Math.abs((await root.boundingBox()).width - enlarged.width) < 1,
      );
      await controls.getByText("Fit", { exact: true }).click();
      assert.deepEqual(await page.locator(".week-sheet").boundingBox(), pane);
      const bed = await atlas.boundingBox();
      for (const related of await page.locator(".graph-node.connected").all()) {
        const r = await related.boundingBox();
        assert.ok(r.x >= bed.x && r.x + r.width <= bed.x + bed.width);
        assert.ok(r.y >= bed.y && r.y + r.height <= bed.y + bed.height);
        assert.ok(
          r.x + r.width <= pane.x ||
            r.x >= pane.x + pane.width ||
            r.y + r.height <= pane.y,
          "Fit keeps related cards clear of the reader",
        );
      }
      await page.keyboard.press("Escape");
      assert.equal(await page.locator(".week-sheet").count(), 0);
      assert.deepEqual(await camera(), beforeReading);
      await page.locator(".question-trigger").click();
      await page.locator(".question-options button").first().click();
      await page.locator(".week-steps button").last().click();
      assert.match(await page.locator(".week-steps").innerText(), /2 *\/ *4/);
      await page.keyboard.press("Escape");
      await days.first().click();
      assert.equal(await page.locator(".graph-node").count(), 12);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await days.nth(1).click();
      await checkReaderSlide(page, root);
      console.log("weekly", width, "OK");
    }
    // Short lessons should shrink the paper, never the viewport or its controls.
    data = fixture(6, 2);
    data.groups[0].subtitle = "What is the main question?";
    data.weeks = [[1, 2], [1, 3], [1, 3, 5], [1, 2, 3, 5], [1]].map(
      (ids, i) => ({ day: "2026-03-0" + (i + 1), ids }),
    );
    await page.setViewportSize({ width: 1920, height: 911 });
    await page.goto(url + "/knowledge");
    await atlas.waitFor();
    const tabs = page.locator(".week-nav button[aria-pressed]");
    const bounds = await atlas.boundingBox();
    for (const [index, lesson] of data.weeks.entries()) {
      await tabs.nth(index + 1).click();
      assert.equal(
        await page.locator(".graph-node").count(),
        lesson.ids.length,
      );
      assert.deepEqual(await atlas.boundingBox(), bounds);
      const { offset, gaps } = await atlas.evaluate((el) => {
        const box = (item) => item.getBoundingClientRect();
        const lanes = Array.from(el.querySelectorAll(".study-lane"), box);
        const cards = Array.from(el.querySelectorAll(".graph-node"), box);
        const bottom = (items) => Math.max(...items.map((r) => r.bottom));
        return {
          offset: lanes[0].top - box(el).top - (box(el).bottom - bottom(lanes)),
          gaps: lanes.map((lane) => {
            const notes = cards.filter(
              (r) => r.x >= lane.x && r.x < lane.right,
            );
            return lane.bottom - bottom(notes);
          }),
        };
      });
      assert.ok(Math.abs(offset) <= 1, "center short boards");
      assert.ok(
        gaps.every((gap) => gap >= 10 && gap <= 24),
        "trim lane tails",
      );
      if (index === 0)
        assert.match(
          await page.locator(".atlas-footer").innerText(),
          /2 concepts · 1 link\b/,
        );
    }
    console.log(
      "Sparse lessons, mixed column lengths and toolbar stability OK",
    );
    // Saved lessons have distinct IDs even for identical titles.
    data = fixture(4);
    data.nodes[1].review_scope = "overview";
    data.nodes[2].review_scope = "2026-04-01";
    data.nodes[3].review_scope = "2026-04-08";
    data.weeks = [
      { day: "2026-04-01", ids: [3] },
      { day: "2026-04-08", ids: [4] },
    ];
    data.review_links = [{ source_id: 2, target_id: 4 }];
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(url + "/knowledge");
    await page.locator("#map-concept-1").waitFor();
    assert.equal(await page.locator(".graph-node").count(), 1);
    await page.getByRole("button", { name: "2-week review" }).click();
    await page.locator("#map-concept-2").click();
    await page.locator(".lesson-links button").first().click();
    await page.locator("#map-concept-4.reading").waitFor();
    await page.locator(".week-sheet header button").first().click();
    await page.locator("#map-concept-2.reading").waitFor();
    // The selected course may be on a later page. Its only map is an imported
    // lesson, with more columns than the color palette and numeric topic names.
    paginated = true;
    mode = "en";
    await page.evaluate(() =>
      localStorage.setItem("saidtwice_course_id", "208"),
    );
    data = fixture(12, 9);
    data.groups[0].title = "3D motion";
    data.groups[1].title = "1984";
    data.nodes[0].title = "Decay: A → B";
    data.weeks = [
      { day: "2031-01-06", ids: data.nodes.slice(0, 10).map((n) => n.id) },
      { day: "2031-01-08", ids: [11, 12] },
    ];
    for (const w of data.weeks)
      for (const id of w.ids) data.nodes[id - 1].review_scope = w.day;
    await page.goto(url + "/knowledge?route=999");
    await page.locator("#map-concept-1").waitFor();
    assert.equal(await page.locator(".nav-course strong").innerText(), "Motion lab");
    const dates = page.locator(".week-nav button[aria-pressed]");
    assert.deepEqual(await dates.allTextContents(), ["Jan 6", "Jan 8"]);
    assert.equal(await page.locator(".graph-node").count(), 10);
    const titles = await page.locator(".atlas-heading em").allTextContents();
    assert.equal(titles.length, 9);
    assert.deepEqual(titles.slice(0, 2), ["3D motion", "1984"]);
    assert.match(
      await page.locator("#map-concept-1").innerText(),
      /Decay: A → B/,
    );
    await dates.last().click();
    assert.equal(await page.locator(".graph-node").count(), 2);
    data.nodes[11].review_scope = "overview";
    data.weeks[1].ids = [11];
    await page.reload();
    await page.locator("#map-concept-12").waitFor();
    assert.deepEqual(await dates.allTextContents(), [
      "1-week review",
      "Jan 6",
      "Jan 8",
    ]);
    assert.equal(await page.locator(".graph-node").count(), 1);
    console.log(
      "Off-page course, lessons without base map, same-week meetings and nine groups OK",
    );
    data = fixture(0);
    await page.goto(url + "/knowledge");
    await page.getByText("No concepts yet").waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main();
