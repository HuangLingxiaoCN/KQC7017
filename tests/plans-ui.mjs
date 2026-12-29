import fs from "node:fs";
import Papa from "papaparse";
import { login } from "./login.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "chrome" } : {},
);
const page = await browser.newPage({ viewport: { width: 1240, height: 870 } });
page.setDefaultTimeout(6500);
const origin = "http://127.0.0.1:4189";
const outside = [];
await page.route("**/*", (route) => {
  if (new URL(route.request().url()).origin === origin) return route.continue();
  outside.push(new URL(route.request().url()).origin);
  return route.abort();
});
const btn = (name, scope = page) =>
  scope.getByRole("button", { name, exact: true });
const section = (name) => page.getByRole("region", { name, exact: true });
const active = section("Active plans"),
  history = section("Plan history");
const confirmClick = async (button, accept = true) => {
  page.once("dialog", (d) => (accept ? d.accept() : d.dismiss()));
  await button.click();
};
try {
  await page.goto(origin + "/?client=desktop#plans");
  await login(page, 0);
  await active.waitFor();
  assert.equal(await history.count(), 0);
  const existing = await active.locator(".list").count();
  const tech = await browser.newPage({ viewport: { width: 390, height: 780 } });
  tech.setDefaultTimeout(8000);
  await tech.goto(origin + "/?client=phone");
  await login(tech, 3);
  await tech.getByRole("heading", { name: "My work" }).waitFor();
  await btn("New plan").click();
  await page.getByLabel("Technician", { exact: true }).selectOption("T2");
  await btn("09:00").click();
  await page.getByLabel("Start minute").selectOption("15");
  await page.getByLabel("End minute").selectOption("45");
  await btn("Preview plan").click();
  await page
    .locator(".review")
    .filter({ hasText: "09:15–10:45 MYT" })
    .waitFor();
  await btn("Approve").click();
  const row = active.locator(".list").first();
  await row.waitFor();
  const id = (await row.innerText()).match(/P-\d+/)[0];
  const preview = tech.locator(".ticket").filter({ hasText: id });
  await preview.waitFor();
  assert.match(await preview.innerText(), /WO-/);
  assert.match(await preview.innerText(), /Scheduled/);
  assert.match(await preview.innerText(), /09:15 – 10:45/);
  assert.match(await row.innerText(), /09:15–10:45 MYT/);
  await btn("New plan").click();
  await page.getByLabel("Technician", { exact: true }).selectOption("T2");
  await page
    .getByRole("alert")
    .filter({ hasText: "An active plan already covers" })
    .waitFor();
  await page
    .getByRole("combobox", { name: "Asset", exact: true })
    .selectOption("DMM-08");
  assert(await btn("09:00").isDisabled());
  assert(await btn("10:00").isDisabled());
  await btn("11:00").click();
  await page.getByLabel("Start hour", { exact: true }).selectOption("10");
  await page.getByLabel("Start minute", { exact: true }).selectOption("44");
  assert(await btn("Preview plan").isDisabled());
  await page
    .getByRole("alert")
    .filter({ hasText: "Scheduled maintenance" })
    .waitFor();
  await page.getByLabel("Start minute", { exact: true }).selectOption("45");
  assert(await btn("Preview plan").isEnabled());
  await confirmClick(btn("Back to plans"));
  await tech
    .locator(".incoming")
    .filter({ hasText: "Plan assigned" })
    .waitFor();
  await tech.reload();
  await preview.waitFor();
  assert.equal(
    await tech.locator(".ticket").filter({ hasText: "P-18" }).count(),
    0,
  );
  await btn("Revise", row).click();
  const date = await page.getByLabel("Next due date").inputValue();
  await page.getByLabel("Interval (months)").fill("3");
  await btn("Preview plan").click();
  await btn("Approve").click();
  await row.waitFor();
  assert((await row.innerText()).includes(id));
  assert((await row.innerText()).includes("Every 3 months"));
  await tech.locator(".incoming").filter({ hasText: "Plan updated" }).waitFor();
  assert((await row.innerText()).includes(date));
  assert.equal(await active.locator(".list").count(), existing + 1);
  assert.equal(await history.locator(".list").count(), 0);
  await confirmClick(btn("Delete " + id));
  await btn("History").click();
  await btn("Restore " + id).waitFor();
  await page
    .getByRole("searchbox", { name: "Search plans" })
    .fill("raj " + id.toLowerCase());
  assert.equal(await history.locator(".list").count(), 1);
  const download = page.waitForEvent("download");
  await btn("Export CSV").click();
  const file = await download;
  assert.match(file.suggestedFilename(), /^plans-history-/);
  const csv = Papa.parse(fs.readFileSync(await file.path(), "utf8"), {
    header: true,
  }).data;
  assert.equal(csv.length, 1);
  assert.equal(csv[0].Plan, id);
  assert.equal(csv[0].State, "Deleted");
  assert.equal(csv[0].StartMYT, "09:15");
  await preview.waitFor({ state: "detached" });
  await tech.locator(".incoming").filter({ hasText: "Plan deleted" }).waitFor();
  await page.reload();
  await btn("History").click();
  await confirmClick(btn("Restore " + id));
  await preview.waitFor();
  await tech
    .locator(".incoming")
    .filter({ hasText: "Plan assigned" })
    .waitFor();
  await tech.close();
  console.log(
    "PASS technician sees own future plan on creation, reload, delete and restore",
  );
  await btn("Active").click();
  await confirmClick(btn("Delete " + id));
  await btn("History").click();
  const purge = btn("Delete " + id + " permanently");
  await confirmClick(purge, false);
  assert(await purge.isVisible());
  await confirmClick(purge);
  await history.getByText("No deleted plans.").waitFor();
  await page.reload();
  await active.waitFor();
  assert.equal(await active.locator(".list").count(), existing);
  await btn("History").click();
  await history.getByText("No deleted plans.").waitFor();
  await btn("Active").click();
  await active.waitFor();
  assert.equal(await page.getByText("Superseded").count(), 0);
  // Two sessions of the same author can edit the same private draft.
  await btn("New plan").click();
  await btn("Save draft").click();
  await btn("Edit draft").click();
  const months = page.getByLabel("Interval (months)");
  await months.fill("8");
  const other = await browser.newPage();
  other.setDefaultTimeout(8000);
  await other.goto(page.url());
  await login(other, 0);
  await other.getByLabel("Interval (months)").fill("9");
  await btn("Save draft", other).click();
  await btn("Edit draft", other).waitFor();
  await page.getByRole("alert").filter({ hasText: "Draft changed" }).waitFor();
  assert.equal(await months.inputValue(), "8");
  assert(await btn("Save draft").isDisabled());
  assert(await btn("Preview plan").isDisabled());
  await confirmClick(btn("Back to plans"));
  await btn("Edit draft").click();
  assert.equal(await months.inputValue(), "9");
  await btn("Preview plan").click();
  await btn("Approve").waitFor();
  await other.close();
  await btn("Decline").click();
  await confirmClick(btn("Delete draft"));
  await btn("Edit draft").waitFor({ state: "detached" });
  console.log(
    "PASS concurrent draft editing preserves local input and protects the latest saved version",
  );
  const nav = page.getByRole("navigation");
  for (const person of ["1", "2"]) {
    await btn("Sign out").click();
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    await login(page, Number(person) - 1);
    await btn("Plans", nav).click();
    await active.waitFor();
    await btn("Events", nav).click();
    await page.getByRole("heading", { name: "External events" }).waitFor();
    assert.deepEqual(await nav.getByRole("button").allTextContents(), [
      "Dashboard",
      "Tasks",
      "Plans",
      "Schedule",
      "Activity Log",
      "Events",
    ]);
    assert.equal(
      await nav.locator('[aria-current="true"]').innerText(),
      "Events",
    );
    await btn("Plans", nav).click();
    await active.waitFor();
    await page
      .getByText(person === "1" ? "Nadia Tan" : "H. Wong", { exact: true })
      .waitFor();
    assert.equal(
      await nav.locator('[aria-current="true"]').innerText(),
      "Plans",
    );
    await btn("Events", nav).click();
    await page.getByRole("heading", { name: "External events" }).waitFor();
    await btn("Tasks", nav).click();
    await page.getByRole("heading", { name: "Tasks" }).waitFor();
    await page
      .getByText(person === "1" ? "Nadia Tan" : "H. Wong", { exact: true })
      .waitFor();
    assert.equal(
      await nav.locator('[aria-current="true"]').innerText(),
      "Tasks",
    );
  }
  console.log("PASS Events navigation for both managers");
  assert.deepEqual(outside, []);
  console.log(
    "PASS local UI + PostgreSQL: create, same ID/date update, delete, reload, restore, cancel, purge, reload. No external requests.",
  );
} catch (error) {
  console.log((await page.locator("body").innerText()).slice(0, 850), outside);
  throw error;
} finally {
  await browser.close();
}
