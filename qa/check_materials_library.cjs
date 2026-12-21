/* Run only with the isolated library QA service holding synthetic TEST-10 and TEST-100 courses. */
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const out = "data/qa/library/";
fs.mkdirSync(out, { recursive: true });
const start = "http://127.0.0.1:5173/";
const fixture = "http://127.0.0.1:18942";
async function measureSubmission(el) {
  const result = await el.evaluate((node) => {
    const css = getComputedStyle(node);
    const fields = [...node.children].filter((f) => !f.hasAttribute("popover"));
    const bounds = fields.map((field) => field.getBoundingClientRect());
    const centers = bounds.map((r) => r.top + r.height / 2);
    const available =
      node.clientWidth -
      parseFloat(css.paddingLeft) -
      parseFloat(css.paddingRight);
    const needed =
      bounds.reduce((sum, r) => sum + r.width, 0) +
      parseFloat(css.columnGap) * (fields.length - 1);
    return {
      available,
      needed: Math.ceil(needed),
      single: Math.max(...centers) - Math.min(...centers) < 1,
      overflow: node.scrollWidth - node.clientWidth,
      clipped: fields.some(
        (f) =>
          f.scrollWidth > f.clientWidth + 1 ||
          f.scrollHeight > f.clientHeight + 1,
      ),
      repeated: /Checked |Check the instructions|Confirm instructions/.test(
        node.innerText,
      ),
    };
  });
  assert.equal(result.repeated, false);
  assert.equal(result.clipped, false);
  assert.ok(result.overflow <= 1);
  if (result.needed <= result.available) assert.ok(result.single);
  return result;
}
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(5500);
    const errors = [];
    let catalogRequests = 0;
    p.on("request", (request) => {
      if (new URL(request.url()).pathname.endsWith("/categories"))
        catalogRequests++;
    });
    const filterNames = () =>
      p
        .locator(".material-filters select")
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route(start + "api/**", async (r) => {
      const u = new URL(r.request().url());
      const response = await r.fetch({
        url: fixture + u.pathname.slice(4) + u.search,
      });
      await r.fulfill({ response });
    });
    const btn = (name) => p.getByRole("button", { name, exact: true });
    const dir = p.locator(".directory-link");
    const inv = p.locator(".inventory");
    const first = p.locator(".inventory-row").first();
    async function checkIndicators(selector, expectedHeight) {
      const metrics = await p.locator(selector).evaluateAll((elements) =>
        elements
          .filter((e) => e.offsetWidth)
          .map((e) => ({
            height: e.offsetHeight,
            overflow: Math.max(
              e.scrollWidth - e.clientWidth,
              e.scrollHeight - e.clientHeight,
            ),
            countX: e.querySelector(
              ":scope > span:not(.source-name,.status-chip)",
            )?.offsetLeft,
          })),
      );
      assert.ok(metrics.length > 1);
      assert.ok(
        metrics.every((m) => m.height === expectedHeight && m.overflow <= 1),
      );
      assert.equal(new Set(metrics.map((m) => m.countX)).size, 1);
    }
    const height = () =>
      p.evaluate(() => [
        document.documentElement.scrollHeight,
        document.querySelector(".library-tools").getBoundingClientRect().top +
          scrollY,
        document.querySelector(".materials-layout").offsetHeight,
        document.documentElement.scrollWidth - innerWidth,
      ]);
    const courses = await (await p.request.get(fixture + "/courses")).json();
    const fixtures = courses.items ?? courses;
    for (const [width, h] of [
      [1920, 911],
      [1440, 900],
      [1024, 768],
      [390, 844],
    ]) {
      await p.setViewportSize({ width, height: h });
      for (const n of [10, 100]) {
        await p.goto(start + "materials");
        assert.equal(await p.locator("#course-select").count(), 0);
        if (width <= 760) await btn("Navigation menu").click();
        await p.getByRole("link", { name: "Courses", exact: true }).click();
        const courseId = fixtures.find((item) => item.code === "TEST-" + n).id;
        await p.locator(`[data-course="${courseId}"] .course-card`).click();
        await p.waitForURL(start + "materials");
        await p
          .locator(".source-library .page-heading .eyebrow")
          .filter({ hasText: "TEST-" + n })
          .waitFor();
        await btn("All materials").click();
        const count = p.locator(".library-count");
        await count.filter({ hasText: n + 1 + " items" }).waitFor();
        assert.equal(
          await p.locator(".library-tabs button").first().getAttribute("aria-label"),
          "This week",
        );
        await btn("This week").press("Enter");
        await p.getByText("No materials scheduled this week").waitFor();
        assert.equal(await btn("Browse all materials").count(), 0);
        await btn("All materials").click();
        await count.filter({ hasText: n + 1 + " items" }).waitFor();
        assert.equal(await btn("By type").count(), 0);
        assert.equal(await btn("Paste text").count(), 0);
        const base = await height();
        assert.equal(base[3], 0);
        const previousRequests = catalogRequests;
        await btn("Filters").press("Enter");
        await p.getByLabel("Canvas type").waitFor();
        const names = await filterNames();
        assert.ok(
          names.every((name) => ["Canvas type", "File format"].includes(name)),
        );
        assert.equal(await btn("Reset filters").count(), 0);
        await p.getByLabel("Canvas type").selectOption("files");
        await btn("Reset filters").click();
        assert.equal(await p.getByLabel("Canvas type").inputValue(), "");
        assert.equal(catalogRequests, previousRequests);

        await p.getByLabel("Canvas type").selectOption("files");
        await btn("Apply filters").click();
        await count
          .filter({ hasText: n + " of " + (n + 1) + " items" })
          .waitFor();
        await first.waitFor();
        await p
          .locator(".inventory-row")
          .filter({ hasText: "Lecture 000" })
          .waitFor();
        await checkIndicators(".inventory-row", 72);
        assert.deepEqual(await height(), base);
        const next = inv.getByRole("button", { name: "Next", exact: true });
        for (let offset = 12; offset < n; offset += 12) {
          await next.click();
          await inv
            .locator(".library-pages span")
            .filter({ hasText: new RegExp("^" + (offset + 1) + "[^0-9]") })
            .waitFor();
        }
        assert.deepEqual(await height(), base);
        await btn("By module").click();
        await btn("Filters (1)").waitFor();
        await btn("Clear active filters").click();
        await count.filter({ hasText: n + 1 + " items" }).waitFor();
        assert.deepEqual(await height(), base);
        await dir.filter({ hasText: "Module " + n }).waitFor();
        await checkIndicators(".directory-link", 56);
        await p.screenshot({
          path: out + "directory-" + width + "-" + n + ".png",
          animations: "disabled",
        });
        const area = p.locator(".folder-scroll");
        const last = dir.filter({ hasText: "Module " + n }).last();
        await last.scrollIntoViewIfNeeded();
        const pos = await area.evaluate((e) => e.scrollTop);
        await last.click();
        if (width < 1320) {
          await first.waitFor();
          await btn("All modules").click();
          await p.waitForSelector(".directory-link:focus");
        } else {
          await p
            .locator(".file-pane[data-single]")
            .waitFor({ state: "attached" });
        }
        assert.equal(await area.evaluate((e) => e.scrollTop), pos);
        assert.deepEqual(await height(), base);
        console.log("stable layout", width, n, base, "restored", pos);
      }
      if (width <= 760) await btn("Navigation menu").click();
      await p.getByRole("link", { name: "Knowledge", exact: true }).click();
      await btn("Add concept").click();
      await p
        .locator(".citation-list button")
        .filter({ hasText: "QA evidence" })
        .click();
      await p.locator(".citation-pages").getByText("Next").click();
      await p
        .locator(".citation-list button")
        .filter({ hasText: "paragraph 22." })
        .click();
      await p.getByLabel("Concept name").fill("Fixture reading " + width);
      await p
        .getByLabel("In your own words")
        .fill("QA verification of the original citation.");
      assert.equal(
        await p
          .locator(".new-concept")
          .evaluate((e) => e.scrollWidth - e.clientWidth),
        0,
      );
      await p.screenshot({ path: out + "knowledge-" + width + ".png" });
      await btn("Save concept").click();
      await p.locator(".learning-notice").filter({ hasText: "Concept saved with its original citation." }).waitFor();
      async function openCitation() {
        await p.locator(`.graph-node[aria-label^="Fixture reading ${width}"]`).click();
        await btn("Sources").click();
        await p.getByRole("link", { name: /View in context/ }).click();
      }
      await openCitation();
      await p
        .locator(".passage-row.selected")
        .filter({ hasText: "paragraph 22." })
        .waitFor();
      assert.equal(await p.locator(".concept-entry,.concept-form").count(), 0);
      if (width >= 940) {
        // The passage can be ready while the reader is still sliding over the list.
        const files = p.locator(".file-pane");
        await files.waitFor({ state: "hidden" });
        assert.equal(await files.count(), 1, "keep the list mounted for return");
        await Promise.all([
          p.waitForResponse(
            (res) => res.url().includes("/library?") && res.ok(),
          ),
          btn("Return to library").click(),
        ]);
        await dir.first().waitFor();
        assert.equal(
          await btn("By module").getAttribute("aria-pressed"),
          "true",
        );
        await p.goBack();
        await openCitation();
        await p.locator(".passage-row.selected").waitFor();
      }
      await p.screenshot({ path: out + "citation-" + width + ".png" });
      await p.reload();
      await p
        .locator(".passage-row.selected")
        .filter({ hasText: "paragraph 22." })
        .waitFor();
      console.log("saved, linked and reloaded", width);
    }
    // Use the isolated course only after checking the 10/100 library sizes.
    const cid = fixtures.find((x) => x.code === "TEST-100").id;
    const documents = fixture + "/courses/" + cid + "/materials";
    for (const view of ["source", "type"]) {
      await p.goto(start + "materials?course=" + cid + "&view=" + view);
      await first.waitFor();
      assert.equal(
        await btn("All materials").getAttribute("aria-pressed"),
        "true",
      );
      assert.equal(await btn("By type").count(), 0);
    }
    const sheet = await b.newPage();
    await sheet.setContent(
      '<div style="break-after:page">Front cover</div><p>QA citation</p>',
    );
    const buffer = await sheet.pdf();
    await sheet.close();
    const upload = await p.request.post(documents, {
      multipart: {
        file: { name: "Reading.pdf", mimeType: "application/pdf", buffer },
      },
    });
    assert.equal(upload.status(), 201);
    const { id } = await upload.json();
    const detail = documents + "/" + id;
    const { items } = await (await p.request.get(detail + "/passages")).json();
    const citation = items.find((item) => item.locator_index === 2);
    const original = "/api/courses/" + cid + "/materials/" + id + "/original";
    const requests = [];
    p.on("request", (r) => {
      if (/\/(passages|original)\b/.test(r.url()))
        requests.push(new URL(r.url()).pathname);
    });
    const url = start + "materials?material=" + id;
    const action = p.locator(".local-pdf a[target='_blank']");
    await p.goto(url);
    await action.waitFor();
    assert.equal(await action.getAttribute("href"), original);
    assert.equal(await action.getAttribute("target"), "_blank");
    assert.equal(await p.locator(".passage-panel").count(), 0);
    assert.deepEqual(requests, []);
    const file = await p.request.get(detail + "/original");
    assert.equal(file.headers()["content-type"], "application/pdf");
    assert.deepEqual(await file.body(), buffer);
    await p.goto(url + "&passage=" + citation.id);
    await action.waitFor();
    assert.equal(await action.getAttribute("href"), original + "#page=2");
    assert.deepEqual(requests, [
      "/api/courses/" + cid + "/passages/" + citation.id,
    ]);
    await Promise.all([
      p.waitForResponse((res) => res.url().includes("/library?") && res.ok()),
      btn("Close details").click(),
    ]);
    await action.waitFor({ state: "hidden" });
    console.log(
      "local PDF original, no inline text, citation page and close verified",
    );
    await p.setViewportSize({ width: 1440, height: 900 });
    const work = fixtures.find((x) => x.code === "TEST-WORK").id;
    await p.goto(start + "materials?course=" + work);
    const sync = p.locator(".library-sync");
    await sync.filter({ hasText: "Last sync" }).waitFor();
    assert.equal(await sync.locator("summary").count(), 0);
    assert.doesNotMatch(
      await sync.innerText(),
      /HTTP|readable here|originals saved|Checked/,
    );
    const alert = p.locator(".source-library .error-banner");
    const summary = start + "api/canvas/courses/" + work + "/summary";
    const stored = await (
      await p.request.get(fixture + "/canvas/courses/" + work + "/summary")
    ).json();
    const summaryWithIssues = (route) => route.fulfill({ json: stored });
    await p.route(summary, summaryWithIssues);
    for (const failed of [false, true, false]) {
      Object.assign(stored.last_sync, {
        status: "partial",
        sync_failed: failed,
        failed_reads: { page: 1, image: 2 },
        unavailable_lists: ["files", "pages"],
      });
      await p.reload();
      await sync.filter({ hasText: "Last sync" }).waitFor();
      assert.doesNotMatch(
        await sync.innerText(),
        /unavailable|links only|missing|partial/i,
      );
      if (failed) await alert.filter({ hasText: "finish syncing" }).waitFor();
      assert.equal(await alert.count(), Number(failed));
    }
    await p.unroute(summary, summaryWithIssues);
    // Simulate failed operations in the browser without contacting Canvas.
    const deny = (route) =>
      route.fulfill({
        status: 403,
        json: { detail: "Canvas returned HTTP 403" },
      });
    const failedSync = start + "api/canvas/courses/" + work + "/sync";
    await p.route(failedSync, deny);
    await btn("Sync Canvas").click();
    await alert.filter({ hasText: "Canvas connection" }).waitFor();
    assert.doesNotMatch(await alert.innerText(), /403|Reset view/);
    await p.unroute(failedSync, deny);
    await btn("Submissions").click();
    await sync.filter({ hasText: "Checked" }).waitFor();
    const failedCheck =
      start + "api/canvas/courses/" + work + "/submissions/refresh";
    await p.route(failedCheck, deny);
    await btn("Check submissions").click();
    await alert.filter({ hasText: "latest status" }).waitFor();
    assert.doesNotMatch(await alert.innerText(), /403|Reset view/);
    assert.match(await sync.innerText(), /Checked/);
    await p.unroute(failedCheck, deny);
    for (const [width, height] of [
      [1440, 900],
      [1024, 768],
      [390, 844],
    ]) {
      await p.setViewportSize({ width, height });
      if (width === 390) {
        // Compact mode retains the open selection when narrowing the desktop.
        await p.locator("dialog[open] .submission-detail").waitFor();
        await p.keyboard.press("Escape");
        await p.locator("dialog[open]").waitFor({ state: "hidden" });
      }
      for (const [group, state] of [
        ["Unsubmitted", "unsubmitted"],
        ["Submitted", "graded"],
        ["Submitted", "submitted"],
        ["Grade recorded", "graded_only"],
      ]) {
        if (await btn("All statuses").isVisible())
          await btn("All statuses").click();
        await p.locator('.directory-link[data-key="' + group + '"]').click();
        if (width < 1320 || group === "Submitted") {
          const target = p
            .locator(".inventory-row")
            .filter({
              hasText:
                state === "submitted"
                  ? "Fixture 5"
                  : state === "graded"
                    ? "Fixture 2"
                    : "Fixture",
            })
            .first();
          await target.click();
        }
        const fields = p.locator(".submission-detail");
        await fields.locator("." + state).waitFor();
        const m = await measureSubmission(fields);
        if (width === 1440) assert.ok(m.single);
        assert.equal(
          await p.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
          0,
        );
        await fields.screenshot({
          path: out + "submission-" + state + "-" + width + ".png",
        });
        if (width === 390) {
          await p.keyboard.press("Escape");
          await p.locator("dialog[open]").waitFor({ state: "hidden" });
        }
      }
      assert.equal(
        await p
          .locator('.directory-link[data-key="No online submission"]')
          .count(),
        1,
      );
      assert.equal(await btn("Sync Canvas").count(), 0);
      assert.equal(await p.getByLabel("Submission method").count(), 0);
      assert.equal(await btn("Focus on reading").count(), 0);
      assert.equal(
        await p.getByRole("link", { name: "Open saved page" }).count(),
        0,
      );
      await btn("Filters").click();
      await p.getByLabel("Submission method").waitFor();
      await p.getByLabel("Deadline").waitFor();
      assert.deepEqual(await filterNames(), ["Deadline", "Submission method"]);
      await p.getByLabel("Submission method").selectOption("online_upload");
      await p.keyboard.press("Escape");
      await p.locator(".organize-dialog").waitFor({ state: "hidden" });
      await btn("Filters").waitFor();
      await btn("All materials").click();
      await p
        .locator(".inventory-row")
        .filter({ hasText: "Fixture 3" })
        .waitFor();
      await btn("Filters").click();
      await p.getByLabel("Submission status").waitFor();
      assert.deepEqual(await filterNames(), [
        "Canvas type",
        "Submission status",
        "Deadline",
      ]);
      await p.getByLabel("Submission status").selectOption("unsubmitted");
      await btn("Apply filters").click();
      await p.locator(".library-count").filter({ hasText: "1 of 5" }).waitFor();
      await btn("Submissions").click();
      await btn("Filters").waitFor();
      await p
        .locator(".library-count")
        .filter({ hasText: "5 activities" })
        .waitFor();
      await btn("All materials").click();
      const entry = p
        .locator(".inventory-row")
        .filter({ hasText: "Fixture 3" });
      await entry.click();
      const activity = p
        .locator(".submission-detail")
        .filter({ hasText: "Course activity" });
      await activity.waitFor();
      assert.doesNotMatch(
        await activity.innerText(),
        /Ungraded|Unsubmitted|No online submission|Grade recorded/i,
      );
      await measureSubmission(activity);
      await activity.screenshot({
        path: out + "submission-no_online-" + width + ".png",
      });
      if (width === 390) {
        await p.keyboard.press("Escape");
        await p.locator("dialog[open]").waitFor({ state: "hidden" });
      }
      await btn("Submissions").click();
      await p.locator('.directory-link[data-key="Unsubmitted"]').waitFor();
      assert.equal(
        await p
          .locator('.directory-link[data-key="All online work"] span')
          .innerText(),
        "4",
      );
      if (width === 1024) {
        await p.locator('.directory-link[data-key="Unsubmitted"]').click();
        await p
          .locator(".inventory-row")
          .filter({ hasText: "Fixture 1" })
          .click();
        await p.locator(".submission-detail .unsubmitted").waitFor();
      }
      console.log("submission layout", width);
    }
    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
