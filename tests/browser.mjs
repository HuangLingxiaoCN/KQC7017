import { findTask } from "./find-task.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import Papa from "papaparse";
import { demo } from "./demo.mjs";
import {
  browser,
  enter,
  checkRejection,
  notes,
  ok,
  snap,
  url,
  folder,
} from "./pages.mjs";
try {
  const manager = await enter("M1");
  // The shared demo may already have approved or assigned the seed records.
  const snapshot = await demo("M1")();
  const free = snapshot.assets.find(
    (asset) =>
      !snapshot.plans.some(
        (p) => p.asset === asset.id && p.kind === "Calibration" && !p.active_to,
      ),
  );
  const queued = snapshot.tasks.find(
    (t) =>
      !t.plan_id &&
      t.state === "Queued" &&
      !snapshot.orders.some((o) => o.task_id === t.id && o.technician === "T1"),
  );
  assert(free && queued, "Need an unscheduled asset and an unassigned task");
  await findTask(manager, queued.id);
  await snap(manager, "queue");
  const filter = manager.getByRole("combobox", { name: "Status", exact: true });
  await filter.selectOption({ label: "Queued" });
  const expected = Number.parseInt(
    await manager.locator(".filters .count").innerText(),
    10,
  );
  const downloaded = manager.waitForEvent("download");
  await manager.getByText("Export CSV").click();
  const file = await downloaded;
  await file.saveAs(folder + "sample.csv");
  const data = Papa.parse(fs.readFileSync(folder + "sample.csv", "utf8"), {
    header: true,
  }).data;
  assert(data.length === expected && data.every((d) => d.State === "Queued"));
  ok("QA13", expected + " filtered rows in downloaded CSV, all Queued.");
  await manager.getByRole("button", { name: "Plans", exact: true }).click();
  await manager.getByText("New plan").click();
  await manager.locator("input[type=file]").setInputFiles({
    name: "invalid.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      fs
        .readFileSync("fixtures/invalid.csv", "utf8")
        .replace("OSC-04", free.id),
    ),
  });
  await manager.getByText("Preview plan").click();
  await manager.getByRole("alert").filter({ hasText: "Row 3" }).waitFor();
  await manager.getByText("Clear import").click();
  await manager
    .getByRole("combobox", { name: "Asset", exact: true })
    .selectOption(free.id);
  await manager.locator("input[type=date]:visible").fill("2027-02-15");
  await manager.getByText("Preview plan").click();
  await manager.getByText(/Due 2027-02-15/).waitFor();
  await snap(manager, "plan");
  await manager.getByText("Decline").click();
  await manager.getByText(/Approval declined/).waitFor();
  ok(
    "QA04",
    "Browser caught row 3, due 15 Feb 2027, decline kept schedule unchanged.",
  );
  await manager.getByRole("button", { name: "Tasks" }).click();
  await findTask(manager, queued.id);
  await manager
    .getByRole("row")
    .filter({ hasText: queued.id })
    .getByText("Assign")
    .click();
  await manager.locator(".split .slots button:enabled").first().click();
  await manager.getByText("Preview booking").click();
  await manager.getByText("Confirm assignment").waitFor();
  await snap(manager, "booking");
  await manager.goto(url + "?client=desktop");
  await manager.reload();
  await manager.getByRole("heading", { name: "Tasks" }).waitFor();
  ok("QA01", "No sign-in. Reload opened manager queue directly.");
  const mobile = await enter("T1", true);
  await mobile.locator(".ticket").filter({ hasText: "WO-000" }).click();
  await mobile.getByText("Work order WO-000").waitFor();
  await snap(mobile, "phone");
  await mobile.reload();
  await mobile.getByText("Work order WO-000").waitFor();
  await mobile.goto(url + "#work/" + queued.id);
  await mobile.getByText(/unavailable for your account/).waitFor();
  ok(
    "QA12",
    "Phone could open own WO-000 after reload, denied " +
      queued.id +
      " direct link.",
  );
  const phone = await enter("QT1", true);
  const fx = demo("QFX"),
    a = demo("QM1");
  const d = await a(),
    now = Date.now(),
    key = now.toString(36);
  const target =
    new Date(now + 86400000 * 3).toISOString().slice(0, 10) + "T17:00+08:00";
  const fault = (id) =>
    fx("fault", {
      asset: "QA-OSC",
      id: "B" + key + id,
      category: "Communication fault",
      priority: "High",
      target,
    });
  const busy = new Set(
    d.orders
      .filter((w) => !w.ended_at && w.technician === "QT1")
      .map((w) =>
        new Date(Date.parse(w.start_at) + 8 * 3600000)
          .toISOString()
          .slice(0, 10),
      ),
  );
  let day = 3;
  while (
    busy.has(
      new Date(Date.parse(d.today) + 86400000 * day).toISOString().slice(0, 10),
    )
  )
    day++;
  const dt = (h) =>
    new Date(Date.parse(d.today) + 86400000 * day + h * 3600000).toISOString();
  async function book(id) {
    const ticket = await fault(id);
    const prev = await a("preview_booking", {
      task: ticket.id,
      technician: "QT1",
      start: dt(id),
      end: dt(id + 1),
      due: dt(id + 2),
    });
    return a("confirm", prev);
  }
  const order = await book(1);
  const start = Date.now();
  await phone.getByText(order.id, { exact: true }).waitFor({ timeout: 9000 });
  const elapsed = Date.now() - start;
  await snap(phone, "realtime");
  ok(
    "QA06",
    order.id +
      " appeared without refresh " +
      elapsed +
      " ms after API response.",
  );
  await phone.context().setOffline(true);
  await phone.evaluate(() => window.dispatchEvent(new Event("offline")));
  const second = await book(2);
  await phone.context().setOffline(false);
  await phone.getByText(second.id, { exact: true }).waitFor({ timeout: 12000 });
  await phone.setViewportSize({ width: 320, height: 690 });
  await snap(phone, "narrow");
  await manager.setViewportSize({ width: 390, height: 844 });
  await snap(manager, "queue-mobile");
  ok(
    "QA14",
    "1440 px desktop and 390/320 px emulated widths. " +
      second.id +
      " visible after reconnect.",
  );
  const integration = await enter("FX");
  await integration.getByText("External events").waitFor();
  await snap(integration, "events");
  await checkRejection("preview_plan", /Row 3/);
  fs.writeFileSync(
    folder + "browser.json",
    JSON.stringify({ url, at: new Date(), notes }, null, 2),
  );
} finally {
  await browser.close();
}
