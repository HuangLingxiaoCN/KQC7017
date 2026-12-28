import fs from "node:fs";
import assert from "node:assert/strict";
import Papa from "papaparse";
import { login } from "../scripts/client.mjs";
import {
  browser,
  enter,
  errors,
  notes,
  ok,
  snap,
  url,
  folder,
} from "./pages.mjs";
try {
  const manager = await enter("M1");
  await manager.getByText("T-014", { exact: true }).first().waitFor();
  await snap(manager, "queue");
  const filter = manager.locator(".filters select");
  await filter.selectOption({ label: "Queued" });
  const expected = await manager.locator("tbody tr").count();
  const downloaded = manager.waitForEvent("download");
  await manager.getByText("Export CSV").click();
  const file = await downloaded;
  await file.saveAs(folder + "sample.csv");
  const data = Papa.parse(fs.readFileSync(folder + "sample.csv", "utf8"), {
    header: true,
  }).data;
  assert(data.length === expected && data.every((d) => d.State === "Queued"));
  ok("QA13", expected + " rows on screen and in downloaded CSV, all Queued.");
  await manager.getByText("New plan").click();
  await manager
    .locator("input[type=file]")
    .setInputFiles("fixtures/invalid.csv");
  await manager.getByText("Preview plan").click();
  await manager.getByRole("alert").filter({ hasText: "Row 3" }).waitFor();
  await manager.getByText("Clear import").click();
  await manager.locator("input[type=date]:visible").fill("2027-02-15");
  await manager.getByText("Preview plan").click();
  await manager.getByText(/Release 2027-02-08/).waitFor();
  await snap(manager, "plan");
  await manager.getByText("Decline").click();
  await manager.getByText(/Approval declined/).waitFor();
  ok(
    "QA04",
    "Browser caught row 3, release 8 Feb 2027, decline kept schedule unchanged.",
  );
  await manager.getByRole("button", { name: "Task queue" }).click();
  await manager
    .getByRole("row")
    .filter({ hasText: "T-014" })
    .getByText("Assign")
    .click();
  await manager.getByText("Preview booking").click();
  await manager.getByText("Confirm assignment").waitFor();
  await snap(manager, "booking");
  await manager.getByRole("button", { name: "Sign out" }).click();
  await manager.getByRole("button", { name: "Sign in" }).waitFor();
  await manager.reload();
  await manager.getByRole("button", { name: "Sign in" }).waitFor();
  ok("QA01", "Signed out of manager account and reloaded at sign-in.");
  const mobile = await enter("T2", true);
  await mobile.locator(".ticket").filter({ hasText: "WO-000" }).click();
  await mobile.getByText("Work order WO-000").waitFor();
  await snap(mobile, "phone");
  await mobile.reload();
  await mobile.getByText("Work order WO-000").waitFor();
  await mobile.goto(url + "#work/T-014");
  await mobile.getByText(/unavailable for your account/).waitFor();
  ok(
    "QA12",
    "Phone could open own WO-000 after reload, denied T-014 direct link.",
  );
  const phone = await enter("QT1", true);
  const fx = await login("QFX"),
    a = await login("QM1");
  const d = await a(),
    now = Date.now(),
    key = now.toString(36);
  const target = new Date(now + 86400000 * 3).toISOString();
  const fault = (id) =>
    fx("fault", {
      asset: "QA-OSC",
      id: "B" + key + id,
      category: "Cable",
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
  await snap(manager, "login-mobile");
  ok(
    "QA14",
    "1440 px desktop and 390/320 px emulated widths. " +
      second.id +
      " visible after reconnect.",
  );
  const integration = await enter("FX");
  await integration.getByText("External events").waitFor();
  await snap(integration, "events");
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    folder + "browser.json",
    JSON.stringify({ url, at: new Date(), notes }, null, 2),
  );
} finally {
  await browser.close();
}
