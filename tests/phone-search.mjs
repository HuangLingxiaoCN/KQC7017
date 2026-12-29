import { chromium } from "playwright";
import assert from "node:assert/strict";
import { login } from "./login.mjs";

const host = "http://127.0.0.1:4189/";
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "chrome" } : {},
);
const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
p.setDefaultTimeout(6000);
const btn = (name) => p.getByRole("button", { name, exact: true });
const ids = () => p.locator(".ticket .code").allTextContents();
const fit = async () =>
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth + 1));
try {
  await p.route("**/rpc/f3_session_api", async (r) => {
    const d = await (await r.fetch()).json();
    if (d.tasks) {
      const date = (days) =>
        new Date(Date.parse(d.today) + days * 86400000)
          .toISOString()
          .slice(0, 10);
      await p.clock.setFixedTime(new Date(date(0) + "T08:30+08:00"));
      const base = d.tasks[0];
      d.tasks = [
        "Oscilloscope",
        "Power supply",
        "Multimeter",
        "Signal generator",
        "Test meter",
      ].map((asset_name, i) => ({
        ...base,
        id: "T-20" + i,
        asset_name,
        asset: ["OSC-04", "PSU-02", "DMM-08", "SG-05", "TM-01"][i],
        kind: i === 1 ? "Repair" : "Calibration",
        holds: [],
        instructions: "Check connectors",
        priority: i === 0 ? "Urgent" : "Normal",
        state:
          i === 1 ? "Pending verification" : i >= 3 ? "Completed" : "Assigned",
        plan_id: i === 2 ? "P-33" : null,
        original_plan_id: null,
        deleted_at: null,
        completed_at: null,
        original_due_at: date(i === 1 ? -1 : 1) + "T17:00+08:00",
      }));
      d.orders = d.tasks.map((t, i) => ({
        ...d.orders[0],
        id: "WO-20" + i,
        task_id: t.id,
        technician: d.user.id,
        technician_name: d.user.name,
        due_at: t.original_due_at,
        start_at: date([0, -1, 1, -2, -3][i]) + "T09:00+08:00",
        end_at: date([0, -1, 1, -2, -3][i]) + "T10:00+08:00",
        ended_at: i >= 3 ? t.original_due_at : null,
        cancelled: i === 4,
      }));
      d.updates = [];
      d.events = [];
    }
    await r.fulfill({ json: d });
  });
  await p.goto(host + "?client=phone");
  await login(p, 2);
  const query = p.getByRole("searchbox", { name: "Search work orders" });
  await query.waitFor();
  await p.screenshot({ path: "test-results/overview/phone.png" });
  assert.deepEqual(await ids(), ["WO-201", "WO-200", "WO-202"]);
  await p.locator(".next-job").click();
  await btn("Back").click();
  for (const [period, id] of [
    ["Today", 0],
    ["Upcoming", 2],
    ["Overdue", 1],
  ]) {
    const toggle = p.getByRole("button", {
      name: new RegExp("1\\s*" + period),
    });
    await toggle.click();
    assert.deepEqual(await ids(), ["WO-20" + id]);
  }
  await btn("Clear").click();
  await query.fill("  p-33  CHECK  dmm");
  await btn("Filters").click();
  const filter = (name, v) => p.getByRole("combobox", { name }).selectOption(v);
  await filter("Source", "Plan");
  await filter("Status", "Scheduled");
  assert.deepEqual(await ids(), ["WO-202"]);
  await p.setViewportSize({ width: 320, height: 750 });
  await fit();
  await p.locator(".ticket").click();
  await btn("Back").click();
  assert.equal(await query.inputValue(), "  p-33  CHECK  dmm");
  await filter("Priority", "High");
  await btn("Clear filters").click();
  assert.equal((await ids()).length, 3);
  await query.fill("Urgent");
  await p.getByRole("button", { name: /History/ }).click();
  await filter("Status", "Cancelled");
  assert.deepEqual(await ids(), ["WO-204"]);
  await p.getByRole("button", { name: /Active/ }).click();
  assert.deepEqual(await ids(), ["WO-200"]);
  await p.context().setOffline(true);
  await btn("Retry").waitFor();
  assert.equal(await query.inputValue(), "Urgent");
  await p.context().setOffline(false);
  await btn("Retry").waitFor({ state: "hidden" });
  await p.getByRole("button", { name: /History/ }).click();
  assert.deepEqual(await ids(), ["WO-204"]);
  console.log(
    "PASS MYT overview, search, independent filters, 320px, detail back and reconnection",
  );
  const manager = await browser.newPage();
  manager.setDefaultTimeout(6000);
  await manager.goto(host + "?client=desktop");
  await login(manager, 0);
  const click = (name) =>
    manager.getByRole("button", { name, exact: true }).click();
  await click("Tasks");
  await click("New task");
  const field = manager.locator('input[name="instructions"]');
  await field.fill("Unsaved task");
  manager.once("dialog", (d) => d.dismiss());
  await click("Plans");
  assert.equal(await field.inputValue(), "Unsaved task");
  manager.once("dialog", (d) => d.accept());
  await click("Plans");
  await manager.getByRole("searchbox", { name: "Search plans" }).waitFor();
  console.log("PASS draft leave confirmation and cancellation");
  // Discard the first response after the server commits. The retry must reuse the key.
  const created = [];
  await manager.route("**/rpc/f3_session_api", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action !== "create_task") return route.continue();
    const response = await route.fetch();
    const { id } = await response.json();
    created.push({ key: body.payload.request, id });
    if (created.length === 1) return route.abort("failed");
    return route.fulfill({ response });
  });
  await click("Tasks");
  await click("New task");
  await field.fill("Check after lost response");
  await click("Create task");
  await manager.getByText(/save could not be confirmed/).waitFor();
  assert.equal(await field.inputValue(), "Check after lost response");
  await click("Create task");
  await manager.waitForURL(/#work\/T-/);
  assert.equal(created.length, 2);
  assert(created[0].id && created[0].key);
  assert.deepEqual(created[0], created[1]);
  console.log("PASS lost write response, unchanged form and safe retry");
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(0, 800));
  throw e;
} finally {
  await browser.close();
}
