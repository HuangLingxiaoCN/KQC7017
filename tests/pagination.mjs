import { login } from "./login.mjs";
import { findTask } from "./find-task.mjs";
// Run with npm run plans:local. All extra records live only inside this browser test.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import Papa from "papaparse";
const base = "http://127.0.0.1:4189";
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "chrome" } : {},
);
const page = await browser.newPage({ viewport: { width: 1260, height: 860 } });
page.setDefaultTimeout(7000);
const button = (name) => page.getByRole("button", { name, exact: true });
const size = page.getByRole("combobox", { name: "Per page" });
const rows = page.locator(".plan-panel .list, .tablepanel:visible tbody tr");
const range = page.locator(".pagination:visible > span");
const outside = [];
let count = 41;
await page.route("**/*", async (route) => {
  const req = route.request();
  if (new URL(req.url()).origin !== base) {
    outside.push(new URL(req.url()).origin);
    return route.abort();
  }
  if (!req.url().endsWith("/rpc/f3_session_api")) return route.continue();
  assert.equal(req.postDataJSON().action, "dashboard");
  const data = await (await route.fetch()).json();
  const sample = data.plans[0];
  data.plans = Array.from({ length: count + 27 }, (_, i) => ({
    ...sample,
    id: "PX-" + (100 + i),
    active_to: null,
    deleted_at:
      i < count ? null : new Date(Date.UTC(2026, 11, 28, 0, -i)).toISOString(),
  }));
  data.tasks = Array.from({ length: 43 }, (_, i) => ({
    ...data.tasks[0],
    id: "TX-" + (100 + i),
    state: i < 31 ? "Queued" : "Assigned",
  }));
  await route.fulfill({ json: data });
});
async function check(n, text) {
  await range.filter({ hasText: text }).waitFor();
  assert.equal(await range.innerText(), text);
  assert.equal(await rows.count(), n);
}
async function fit() {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
}
try {
  await page.goto(base + "/?client=desktop#plans");
  await login(page, 0);
  await check(5, "1–5 of 41");
  assert(await button("Previous page").isDisabled());
  await button("Next page").click();
  await check(5, "6–10 of 41");
  await size.selectOption("20");
  await check(20, "1–20 of 41");
  await button("Page 3").click();
  await check(1, "41–41 of 41");
  assert(await button("Next page").isDisabled());
  await button("History").click();
  await check(5, "1–5 of 27");
  await size.selectOption("10");
  await button("Page 3").click();
  await check(7, "21–27 of 27");
  await button("Active").click();
  await check(1, "41–41 of 41");
  count = 40;
  await button("Refresh").click();
  await check(20, "21–40 of 40");
  await button("History").click();
  await check(7, "21–27 of 27");
  await button("Previous page").click();
  await check(10, "11–20 of 27");
  await page.reload();
  await check(20, "1–20 of 40");
  await button("History").click();
  await check(10, "1–10 of 27");
  await fit();
  await button("Task queue").click();
  await check(5, "1–5 of 43");
  await button("Page 5").click();
  await check(5, "21–25 of 43");
  await button("Page 7").click();
  await check(5, "31–35 of 43");
  await page
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("Queued");
  await check(5, "1–5 of 31");
  await size.selectOption("20");
  await button("Next page").click();
  await check(11, "21–31 of 31");
  const download = page.waitForEvent("download");
  await button("Export CSV").click();
  const csv = Papa.parse(
    fs.readFileSync(await (await download).path(), "utf8"),
    { header: true },
  ).data;
  assert.equal(csv.length, 31);
  assert(csv.every((t) => t.State === "Queued"));
  await page.getByLabel("Due from").fill("2099-01-01");
  await page.getByText(/No tasks match/).waitFor();
  assert.equal(await range.count(), 0);
  await button("Clear").click();
  await check(20, "1–20 of 43");
  await size.selectOption("10");
  await check(10, "1–10 of 43");
  await findTask(page, "TX-142");
  await check(3, "41–43 of 43");
  await findTask(page, "TX-101");
  await check(10, "1–10 of 43");
  await fit();
  for (const width of [980, 825, 390, 340]) {
    await page.setViewportSize({ width, height: 780 });
    await fit();
    await button("Plans").click();
    await button("History").click();
    await fit();
    await button("Task queue").click();
  }
  assert.deepEqual(outside, []);
  console.log(
    "PASS independent page settings, tabs, paging, last-page shrink, filters, CSV, narrow screens",
  );
} catch (error) {
  console.log(
    (await page.locator("body").innerText()).slice(0, 600),
    await page.viewportSize(),
  );
  throw error;
} finally {
  await browser.close();
}
