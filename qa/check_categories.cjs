/* Disposable TEST-CAT courses only. The fixture service replaces inference in memory. */
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
const fixture = "http://127.0.0.1:18942";
const start = "http://127.0.0.1:5173/";
const out = "data/qa/library/category-";
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(6500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route(start + "api/**", async (route) => {
      const u = new URL(route.request().url());
      const response = await route.fetch({
        url: fixture + u.pathname.slice(4) + u.search,
      });
      await route.fulfill({ response });
    });
    const courses = await (await p.request.get(fixture + "/courses")).json();
    const btn = (name) => p.getByRole("button", { name, exact: true });
    const manage = async (action) => {
      const trigger = p.locator(".category-menu summary");
      await trigger.press("Enter");
      await btn(action).click();
    };
    const dialog = p.locator(".organize-dialog[open]");
    const close = async () => {
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
    };
    for (const [width, height] of [
      [1440, 900],
      [1024, 768],
      [390, 844],
    ]) {
      const cid = (courses.items ?? courses).find(
        (c) => c.code === "TEST-CAT-" + width,
      ).id;
      await p.setViewportSize({ width, height });
      await p.goto(start + "materials?course=" + cid);
      const snap = async (name) => {
        await p.waitForTimeout(300);
        const overflow = await p.evaluate(() => [
          document.documentElement.scrollWidth - innerWidth,
          ...[
            ...document.querySelectorAll(
              ".organize-dialog,.organize-scroll,.inventory-header,.library-tools,.library-tabs,.directory-link,.purpose-details button,.review-entry",
            ),
          ].map((n) => n.scrollWidth - n.clientWidth),
        ]);
        await p.screenshot({ path: out + name + "-" + width + ".png" });
        assert.ok(Math.max(...overflow) <= 1, name + ":" + overflow.join(","));
      };
      const narrow = width < 1320;
      const syllabus = p.locator(".directory-link[data-key=syllabus]");
      await syllabus.waitFor();
      assert.ok(await syllabus.isDisabled());
      if (narrow) await p.locator(".directory-link[data-key=reading]").click();
      await p
        .locator(".inventory-row")
        .filter({ hasText: "B Exercise" })
        .click();
      await btn("Set category").click();
      await btn("New subcategory").click();
      await dialog.getByLabel("Subcategory name").fill("Team practice");
      await dialog.getByLabel("Parent group").selectOption("assignments");
      await dialog
        .getByLabel("What belongs in this subcategory?")
        .fill("Team sessions and workshops");
      await btn("Save category").click();
      await dialog.getByText("Category saved.").waitFor();
      await dialog.getByText("B Exercise").waitFor();
      await dialog
        .locator("option")
        .filter({ hasText: "Team practice" })
        .waitFor({ state: "attached" });
      assert.ok(await dialog.getByRole("checkbox").isChecked());
      await snap("choice");
      await btn("Save choice").click();
      await dialog.waitFor({ state: "hidden" });
      await p.reload();
      await p
        .locator(".directory-link")
        .filter({ hasText: "Assignments" })
        .waitFor();
      assert.equal(
        await p.locator(".directory-link[aria-expanded]").count(),
        0,
      );
      assert.equal(await btn("Organize").count(), 0);
      await manage("Edit subcategories");
      await btn("Edit Team practice").click();
      assert.equal(
        await dialog.getByLabel("Parent group").inputValue(),
        "assignments",
      );
      await dialog.getByLabel("Parent group").selectOption("class");
      await dialog.getByLabel("Subcategory name").fill("Workshop preparation");
      await btn("Save category").click();
      await btn("Edit Workshop preparation").waitFor();
      await close();
      await manage("Get AI suggestions");
      const generate = btn("Generate suggestions (2)");
      await generate.waitFor();
      assert.ok(await generate.isDisabled());
      await dialog.getByRole("checkbox").check();
      await generate.click();
      await dialog.getByText("Synthetic suggestion").first().waitFor();
      assert.equal(await dialog.locator(".review-entry").count(), 2);
      await close();
      await btn("Review suggestions (2)").click();
      await dialog.getByLabel("Select page").check();
      await snap("review");
      await btn("Apply (2)").click();
      await dialog.getByText("2 items applied.").waitFor();
      await close();
      await p.reload();
      const detail = p.getByRole("region", { name: "Subcategories" });
      const parent = p.locator(
        ".directory-link[data-key=class][aria-expanded]",
      );
      const expand = async () => {
        await parent.waitFor();
        if ((await parent.getAttribute("aria-expanded")) === "false")
          await parent.press("Enter");
        await detail.waitFor();
        assert.equal(
          await parent.evaluate(
            (button) =>
              button.nextElementSibling?.id ===
              button.getAttribute("aria-controls"),
          ),
          true,
        );
        assert.equal(
          await p.locator(".directory-link[aria-expanded=true]").count(),
          1,
        );
      };
      const layoutHeight = () =>
        p.locator(".materials-layout").evaluate((el) => el.clientHeight);
      await expand();
      // Inspect the actual CSS transition in both directions, independent of
      // the frame rate. A fade or an immediate unmount cannot pass this check.
      const checkSlide = async (opening) => {
        const result = await parent.evaluate(async (button) => {
          const region = document.getElementById(
            button.getAttribute("aria-controls"),
          );
          const heightChange = () =>
            region
              .getAnimations()
              .find(
                (a) =>
                  a instanceof CSSTransition &&
                  a.transitionProperty === "height",
              );
          await heightChange()?.finished;
          const start = region.offsetHeight;
          button.click();
          await Promise.resolve();
          const slide = heightChange();
          if (!slide) return null;
          slide.pause();
          slide.currentTime = slide.effect.getTiming().duration / 2;
          const middle = region.offsetHeight;
          slide.finish();
          await slide.finished;
          return {
            start,
            middle,
            end: region.offsetHeight,
            inert: region.inert,
          };
        });
        assert.ok(result, "Expected an animated disclosure");
        const { start, middle, end, inert } = result;
        assert.equal(inert, !opening);
        assert.equal(opening ? start : end, 0);
        assert.ok(
          opening
            ? start < middle && middle < end
            : start > middle && middle > end,
        );
      };
      await checkSlide(false);
      await checkSlide(true);
      await p.emulateMedia({ reducedMotion: "reduce" });
      const before = await layoutHeight();
      await parent.press("Space");
      assert.equal(await parent.getAttribute("aria-expanded"), "false");
      assert.equal(await detail.count(), 0);
      assert.equal(
        await parent.evaluate(
          (button) => button.nextElementSibling.offsetHeight,
        ),
        0,
      );
      assert.equal(await layoutHeight(), before);
      await expand();
      await p.emulateMedia({ reducedMotion: "no-preference" });
      await snap("inline");
      const counts = await detail
        .locator(".purpose-options span")
        .allTextContents();
      assert.deepEqual(counts.map(Number), [2, 1]);
      assert.equal(
        counts.reduce((sum, n) => sum + Number(n), 0),
        Number(await parent.locator("span").innerText()),
      );
      assert.equal(await layoutHeight(), before);
      const seminar = detail.getByRole("button", { name: "Seminar 2" });
      await seminar.press("Enter");
      await p
        .locator(".inventory-row")
        .filter({ hasText: "B Exercise" })
        .waitFor({ state: "detached" });
      assert.equal(await p.locator(".inventory-row").count(), 2);
      assert.equal(
        await p.locator(".purpose-options [aria-pressed=true]").count(),
        1,
      );
      await snap("assigned");
      if (narrow) {
        await btn("Purposes").click();
        await detail.waitFor();
        assert.ok(
          await seminar.evaluate((el) => document.activeElement === el),
        );
      }
      await btn("All materials").click();
      await p
        .locator(".inventory-row")
        .filter({ hasText: "B Exercise" })
        .waitFor();
      assert.equal(await p.locator(".directory-path").count(), 0);
      assert.equal(await p.locator(".inventory-row").count(), 3);
      await btn("By purpose").click();
      await expand();
      assert.equal(await detail.locator("[aria-pressed=true]").count(), 0);
      if (narrow)
        await detail.getByRole("button", { name: /^All class/ }).click();
      await p
        .locator(".inventory-row")
        .filter({ hasText: "B Exercise" })
        .waitFor();
      assert.equal(await p.locator(".inventory-row").count(), 3);
      // Manual notes alone offer no meaningful Canvas, format, or work filters.
      assert.equal(await btn("Filters").count(), 0);
      const search = p.getByLabel("Find material or module");
      await search.fill("Workshop preparation");
      await p.locator(".library-count").filter({ hasText: "1 of 3" }).waitFor();
      const rows = p.locator(".inventory-row");
      await rows.filter({ hasText: "B Exercise" }).waitFor();
      assert.equal(await rows.count(), 1);
      assert.doesNotMatch(
        await rows.first().innerText(),
        /Workshop preparation/,
      );
      assert.equal(
        await p.locator(".directory-link[aria-expanded]").count(),
        0,
      );
      assert.equal(await detail.count(), 0);
      await search.fill("No matching course label");
      await p.getByText("No matches", { exact: true }).waitFor();
      assert.equal(await btn("Clear filters").count(), 0);
      await btn("Clear search").click();
      await expand();
      assert.equal(
        await btn("By purpose").getAttribute("aria-pressed"),
        "true",
      );
      assert.equal(await btn("Review suggestions (2)").count(), 0);
      await manage("History & undo");
      assert.equal(await btn("Review").count(), 0);
      await dialog
        .locator(".review-entry")
        .filter({ hasText: "Synthetic suggestion" })
        .first()
        .waitFor();
      for (const checkbox of await dialog
        .locator(".review-entry")
        .filter({ hasText: "Synthetic suggestion" })
        .getByRole("checkbox")
        .all())
        await checkbox.check();
      await btn("Undo (2)").click();
      await dialog.getByText("2 items restored.").waitFor();
      await close();
      await p.reload();
      await p
        .locator(".directory-link")
        .filter({ hasText: "Readings & resources" })
        .waitFor();
      assert.equal(
        await p.locator(".directory-link[data-key=class] span").innerText(),
        "1",
      );
      const catalog = await (
        await p.request.get(fixture + "/courses/" + cid + "/categories")
      ).json();
      assert.equal(catalog.pending, 0);
      assert.equal(catalog.eligible, 0);
      await p.locator(".directory-link[data-key=reading]").click();
      await p
        .locator(".inventory-row")
        .filter({ hasText: "C Reflection" })
        .click();
      await btn("Set category").click();
      await dialog.getByLabel("Category for this item").selectOption("exams");
      await btn("Save choice").click();
      await dialog.waitFor({ state: "hidden" });
      await p.reload();
      await p.locator(".directory-link[data-key=exams]").click();
      await p
        .locator(".inventory-row")
        .filter({ hasText: "C Reflection" })
        .click();
      await btn("Set category").click();
      assert.equal(
        await dialog.getByLabel("Category for this item").inputValue(),
        "exams",
      );
      await close();
      if (width === 390) await p.keyboard.press("Escape");
      console.log(
        "synthetic edit, lock, propose, accept, filter, undo, reload",
        width,
      );
    }
    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
