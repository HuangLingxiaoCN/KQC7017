import { chromium } from "playwright";
import { login } from "./login.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import Papa from "papaparse";
const origin = "http://127.0.0.1:4189";
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "chrome" } : {},
);
const errors = [];
async function open(index) {
  const p = await browser.newPage({
    viewport: { width: index === 2 ? 390 : 1280, height: 920 },
  });
  p.setDefaultTimeout(9000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/*", (r) =>
    new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
  );
  await p.goto(
    origin + "/?client=" + (index === 2 ? "phone" : "desktop#dashboard"),
  );
  await login(p, index);
  await p
    .getByRole("heading", {
      name: index === 2 ? "My work" : "Dashboard",
      exact: true,
    })
    .waitFor();
  return p;
}
const btn = (p, name) => p.getByRole("button", { name, exact: true });
const shot = (p, id) =>
  p.screenshot({
    path: "test-results/overview/" + id + ".png",
    animations: "disabled",
    fullPage: true,
  });
const fit = async (p) =>
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
try {
  const [a, b, phone] = await Promise.all([open(0), open(1), open(2)]);
  await a.locator(".legend-link").filter({ hasText: "Queued" }).click();
  assert.equal(await a.getByLabel("Show work").inputValue(), "Queued");
  await a.locator(".metrics button").filter({ hasText: "Overdue" }).click();
  assert.equal(await a.getByLabel("Show work").inputValue(), "Overdue");
  await a.locator(".chart-bars button").nth(2).click();
  await a.locator(".appointment.maintenance").first().waitFor();
  const date = await a.getByLabel("Schedule date").inputValue();
  await a.locator(".appointment.maintenance").first().click();
  await btn(a, "Open work order").click();
  await btn(a, "Back to schedule").click();
  await btn(a, "Week").click();
  await a.locator(".diary-column").nth(6).waitFor();
  await a.getByLabel("Filter technician").selectOption("T1");
  await btn(a, "Day").click();
  await a.getByLabel("Filter technician").selectOption("");
  await btn(b, "Schedule").click();
  await b.getByLabel("Schedule date").fill(date);
  await btn(b, "Day").click();
  async function free(page, hour) {
    await btn(page, "Book " + date + " " + hour + ":00 · A. Lim").click();
    await page.getByRole("dialog").waitFor();
  }
  await free(a, "13");
  await btn(a, "New plan").click();
  assert.equal(
    await a.getByLabel("Start hour", { exact: true }).inputValue(),
    "13",
  );
  assert.equal(await a.getByLabel("First due date").inputValue(), date);
  await btn(a, "Back to schedule").click();
  async function preview(p, id) {
    await free(p, "09");
    await p.locator("dialog select[name=task]").selectOption(id);
    await btn(p, "Assign task").click();
    await btn(p, "Preview booking").click();
    await btn(p, "Confirm assignment").waitFor();
  }
  await Promise.all([preview(a, "T-018"), preview(b, "T-017")]);
  await btn(a, "Confirm assignment").click();
  await b
    .getByText("Availability changed since preview", { exact: true })
    .waitFor();
  await phone.locator(".ticket").filter({ hasText: "T-018" }).waitFor();
  await shot(b, "conflict");
  await b
    .locator(".conflict-box button")
    .filter({ hasText: "10:00–11:00" })
    .click();
  assert.equal(
    await b.getByLabel("Start hour", { exact: true }).inputValue(),
    "10",
  );
  await btn(b, "Preview booking").click();
  await btn(b, "Confirm assignment").click();
  await phone.locator(".ticket").filter({ hasText: "T-017" }).waitFor();
  await btn(a, "Back to schedule").click();
  await a.locator(".appointment.single").filter({ hasText: "T-017" }).waitFor();
  await shot(a, "day");
  await btn(a, "Week").click();
  await a.locator(".diary-column").nth(6).waitFor();
  await shot(a, "week");
  await a.setViewportSize({ width: 340, height: 800 });
  await fit(a);
  await a.setViewportSize({ width: 1280, height: 920 });
  await btn(a, "Activity Log").click();
  await a.getByLabel("Search activity").fill("T-017");
  await a.locator(".activity-row").filter({ hasText: "H. Wong" }).waitFor();
  await a.getByLabel("Operator", { exact: true }).selectOption("M2");
  await a.getByLabel("Action", { exact: true }).selectOption("Work assigned");
  assert.equal(await a.locator(".activity-row").count(), 1);
  const download = a.waitForEvent("download");
  await btn(a, "Export CSV").click();
  const csv = Papa.parse(
    fs.readFileSync(await (await download).path(), "utf8"),
    { header: true },
  ).data;
  assert.equal(csv.length, 1);
  assert.equal(csv[0].Operator, "H. Wong");
  assert.match(csv[0].Details, /T-017/);
  await btn(a, "Clear filters").click();
  await btn(b, "Events").click();
  await b.locator("select[name=order]").selectOption(csv[0].Record);
  await b.locator("input[name=evidence]").fill("TEST-01");
  await btn(b, "Send event").click();
  await a
    .locator(".activity-row")
    .filter({ hasText: "F5 received" })
    .filter({ hasText: "H. Wong" })
    .waitFor();
  await a.reload();
  await a.locator(".activity-row").first().waitFor();
  await shot(a, "activity");
  await a.getByLabel("Action", { exact: true }).selectOption("Plan purged");
  await a.locator(".activity-row").first().waitFor();
  await a.setViewportSize({ width: 340, height: 780 });
  await fit(a);
  await a.setViewportSize({ width: 1280, height: 920 });
  const firstOrder = csv[0].Record;
  const ticket = (id) => phone.locator(".ticket").filter({ hasText: id });
  await ticket(firstOrder)
    .filter({ hasText: "Pending verification" })
    .waitFor();
  const verdict = async (order, kind) => {
    await b.locator("select[name=order]").selectOption(order);
    await b.locator("select[name=kind]").selectOption(kind);
    await b.locator("input[name=evidence]").fill("Check " + order);
    await btn(b, "Send event").click();
  };
  await verdict(firstOrder, "Failed");
  await b.getByRole("alert").filter({ hasText: "reason" }).waitFor();
  await b.locator("input[name=reason]").fill("Repeat the probe check");
  await btn(b, "Send event").click();
  await b.getByText("F5 · Failed", { exact: true }).waitFor();
  await ticket(firstOrder).waitFor({ state: "detached" });
  await btn(a, "Tasks").click();
  await a.getByRole("searchbox", { name: "Search tasks" }).fill("T-017");
  await btn(a, "Reassign").click();
  await a.getByLabel("Booking date").fill(date);
  await btn(a, "10:00").click();
  await btn(a, "Preview booking").click();
  await btn(a, "Confirm assignment").click();
  const retry = await ticket("T-017").locator(".code").innerText();
  assert.notEqual(retry, firstOrder);
  await verdict(retry, "Passed");
  await b.getByText("F5 · Passed", { exact: true }).waitFor();
  await a
    .locator(".workspace > .panel.spread .badge")
    .filter({ hasText: "Completed" })
    .waitFor();
  await phone.reload();
  await phone.getByRole("button", { name: /^History/ }).click();
  await ticket(firstOrder).filter({ hasText: "Returned" }).waitFor();
  await ticket(retry).filter({ hasText: "Completed" }).waitFor();
  await ticket(firstOrder).click();
  await phone.getByText(/Repeat the probe check/).waitFor();
  assert.equal(
    await phone.getByRole("heading", { name: "Work order " + retry }).count(),
    0,
  );
  console.log(
    "PASS F5 failure reason, reassign released slot, pass and separate phone histories",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS calendar, dashboard charts, simultaneous manager previews, new slot, phone sync, live activity, F5 operator and filtered CSV",
  );
} finally {
  await browser.close();
}
