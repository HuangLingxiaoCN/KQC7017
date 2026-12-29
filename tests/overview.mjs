import { chromium } from "playwright";
import { login } from "./login.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import Papa from "papaparse";

const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "chrome" } : {},
);
const origin = "http://127.0.0.1:4189";
const page = await browser.newPage({ viewport: { width: 1280, height: 920 } });
page.setDefaultTimeout(7000);
const btn = (name) => page.getByRole("button", { name, exact: true });
const shot = async (name) => {
  fs.mkdirSync("test-results/overview", { recursive: true });
  await page.screenshot({
    path: "test-results/overview/" + name + ".png",
    fullPage: true,
  });
};
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.route("**/*", (route) =>
  new URL(route.request().url()).origin === origin
    ? route.continue()
    : route.abort(),
);
async function csv() {
  const download = page.waitForEvent("download");
  await btn("Export CSV").click();
  return Papa.parse(fs.readFileSync(await (await download).path(), "utf8"), {
    header: true,
  }).data;
}
try {
  await page.goto(origin + "/?client=desktop#dashboard");
  await login(page, 0);
  await page.getByRole("heading", { name: "Dashboard" }).waitFor();
  await shot("dashboard");
  assert.deepEqual(await page.locator(".metrics strong").allTextContents(), [
    "4",
    "2",
    "1",
    "0",
  ]);
  assert.equal((await csv()).length, 6);
  await page.getByLabel("Show work").selectOption("Overdue");
  const late = await csv();
  assert.equal(late.length, 1);
  assert.equal(late[0].Plan, "P-09");
  assert.equal(late[0].WorkOrder, "WO-000");
  assert.equal(late[0].Overdue, "Yes");
  assert(late[0].StartMYT.endsWith("17:00"));
  assert(late[0].WorkingDueMYT.endsWith("18:00"));
  await page.getByLabel("Show work").selectOption("Pending verification");
  assert(await btn("Export CSV").isDisabled());
  await page.getByLabel("Show work").selectOption("Open");
  for (const width of [1050, 970, 815, 390, 340]) {
    await page.setViewportSize({ width, height: 820 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "Dashboard overflow at " + width,
    );
  }
  await page.setViewportSize({ width: 1280, height: 920 });
  await page.locator(".deadline-row").first().getByRole("button").click();
  await btn("Back to dashboard").click();
  await btn("Plans").click();
  const search = page.getByRole("searchbox", { name: "Search plans" });
  await search.fill("wo-000 LIM");
  const plans = await csv();
  assert.equal(plans.length, 1);
  assert.equal(plans[0].Plan, "P-09");
  await btn("Clear").click();
  await shot("plans");
  await btn("New plan").click();
  assert.equal(await btn("17:00").getAttribute("aria-pressed"), "true");
  await btn("09:00").click();
  assert.equal(await btn("09:00").getAttribute("aria-pressed"), "true");
  assert.equal(await btn("17:00").getAttribute("aria-pressed"), "false");
  await shot("schedule");
  await page.locator("input[type=file]").setInputFiles("fixtures/invalid.csv");
  await btn("Preview plan").click();
  await page.getByRole("alert").filter({ hasText: "Row 3" }).waitFor();
  await page
    .locator("input[type=file]")
    .setInputFiles("public/plan-template.csv");
  await btn("Preview plan").click();
  await page
    .locator(".review")
    .filter({ hasText: "09:00–10:00 MYT" })
    .waitFor();
  page.once("dialog", (d) => d.accept());
  await btn("Tasks").click();
  await shot("tasks");
  await page
    .getByRole("searchbox", { name: "Search tasks" })
    .fill("  oscilloscope  HIGH");
  const tasks = await csv();
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].Task, "T-014");
  await btn("Events").click();
  await page.getByRole("heading", { name: "External events" }).waitFor();
  await btn("Dashboard").click();
  await page.getByRole("heading", { name: "Dashboard" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS Dashboard counts, navigation and layout, filtered CSV, cross-record search and both import formats",
  );
} finally {
  await browser.close();
}
