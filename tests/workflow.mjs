import { findTask } from "./find-task.mjs";
import {
  browser,
  enter,
  checkRejection,
  snap,
  pair,
  folder,
} from "./pages.mjs";
import { demo } from "./demo.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
const button = (p, name) => p.getByRole("button", { name, exact: true });
// Record the first detail render, before a later dashboard can fix stale DOM.
async function observeDetail(p) {
  await p.locator("body").evaluate((body) => {
    window.firstDetail = null;
    const watch = new MutationObserver(() => {
      const badge = body.querySelector(".workspace > .panel.spread .badge");
      if (!badge) return;
      window.firstDetail = {
        hash: location.hash,
        state: badge.textContent,
        orders: Array.from(body.querySelectorAll(".workspace > .split h2"))
          .map((h) => h.textContent)
          .filter((text) => text.startsWith("Work order ")),
      };
      watch.disconnect();
    });
    watch.observe(body, { childList: true, subtree: true });
  });
}
async function checkDetail(p, task, ...orders) {
  const first = await p.locator("body").evaluate(() => window.firstDetail);
  assert.deepEqual(first, {
    hash: "#work/" + task,
    state: "Assigned",
    orders: orders.map((id) => "Work order " + id),
  });
  console.log("PASS first detail", first);
}
try {
  const [{ stage, web: a, phone: tech }, b, bridge] = await Promise.all([
    pair("QM1", "QT2"),
    enter("QM2"),
    enter("QFX"),
  ]);
  const fx = demo("QFX");
  const qa = await demo("QM1")(),
    tag = Date.now().toString(36);
  const busy = new Set(
    qa.orders
      .filter((w) => !w.ended_at && w.technician === "QT2")
      .map((w) =>
        new Date(Date.parse(w.start_at) + 8 * 3600000)
          .toISOString()
          .slice(0, 10),
      ),
  );
  let offset = 2;
  const date = () =>
    new Date(Date.parse(qa.today) + 86400000 * offset)
      .toISOString()
      .slice(0, 10);
  while (busy.has(date())) offset++;
  const day = date();
  const create = async (suffix) =>
    (
      await fx("fault", {
        id: tag + suffix,
        category: "Signal issue",
        asset: "QA-OSC",
        priority: "High",
        target: day + "T17:00+08:00",
      })
    ).id;
  const targets = await Promise.all([create("a"), create("b")]);
  async function preview(page, id, rework = false) {
    await findTask(page, id);
    const row = page.getByRole("row").filter({ hasText: id });
    await button(row, rework ? "Reassign" : "Assign").click();
    await page.locator(".split select[name=technician]").selectOption("QT2");
    await page.locator(".split").getByLabel("Booking date").fill(day);
    if (rework) await button(page, "13:00").click();
    await button(page, "Preview booking").click();
    await button(page, "Confirm assignment").waitFor();
    await observeDetail(page);
  }
  for (const p of [stage, b]) {
    await p.route("**/rest/v1/rpc/f3_demo_api", async (route) => {
      if (route.request().postDataJSON()?.action === "dashboard")
        await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    });
  }
  await Promise.all([preview(a, targets[0]), preview(b, targets[1])]);
  await Promise.all([a, b].map((p) => button(p, "Confirm assignment").click()));
  await Promise.all(
    [a, b].map((p) =>
      p.locator("[role=alert], [role=status]").first().waitFor(),
    ),
  );
  const win = (await a.locator("[role=status]").count()) ? 0 : 1;
  const winner = [a, b][win],
    loser = [b, a][win];
  await loser.getByText(/Slot unavailable/).waitFor();
  if (loser === b) await snap(b, "conflict");
  else
    await stage
      .locator("#desktop")
      .screenshot({ path: folder + "conflict.png" });
  const order = async (p) =>
    (
      await p
        .locator("h2:visible")
        .filter({ hasText: "Work order WO-" })
        .first()
        .innerText()
    )
      .split(" ")
      .pop();
  const first = await order(winner);
  await checkDetail(winner, targets[win], first);
  const openIncoming = async (id) => {
    const notice = tech.locator(".incoming button").filter({ hasText: id });
    await notice.waitFor({ timeout: 8500 });
    await snap(stage, id === first ? "dual-incoming" : "dual-rework");
    await notice.click();
    await tech.getByRole("heading", { name: "Work order " + id }).waitFor();
  };
  if (winner === b) {
    await button(a, "Tasks").click();
    await (await findTask(a, targets[win])).click();
  }
  await openIncoming(first);
  await a.getByRole("heading", { name: "Work order " + first }).waitFor();
  async function review(id, kind) {
    const form = bridge.locator("form").last();
    await form.locator("select[name=order]").selectOption(id);
    await form.locator("select[name=kind]").selectOption(kind);
    await form.locator("[name=evidence]").fill("Ref " + id);
    await form
      .locator("[name=reason]")
      .fill(kind === "Failed" ? "Signal outside tolerance" : "");
    await button(form, "Send event").click();
    await bridge.getByText("F5 · " + kind, { exact: true }).waitFor();
  }
  await review(first, "Received");
  await tech
    .locator(".badge:visible")
    .filter({ hasText: "Pending verification" })
    .waitFor();
  await review(first, "Failed");
  await tech.getByText(/Signal outside tolerance/).waitFor();
  await button(winner, "Back to tasks").click();
  await preview(winner, targets[win], true);
  await button(winner, "Confirm assignment").click();
  await winner.getByText(/Work order WO-.*issued/).waitFor();
  await winner
    .locator("h2:visible")
    .filter({ hasText: "Work order WO-" })
    .nth(1)
    .waitFor();
  const second = await order(winner);
  assert.notEqual(first, second);
  await checkDetail(winner, targets[win], second, first);
  await openIncoming(second);
  await review(second, "Passed");
  await tech
    .locator(".badge:visible")
    .filter({ hasText: "Completed" })
    .waitFor();
  await winner
    .locator(".badge:visible")
    .filter({ hasText: "Completed" })
    .waitFor();
  await winner
    .getByText(/Calibration overdue/)
    .first()
    .waitFor({ state: "attached" });
  await a.locator(".badge:visible").filter({ hasText: "Completed" }).waitFor();
  await a.getByRole("heading", { name: "Work order " + second }).waitFor();
  await tech
    .getByText(/Calibration overdue/)
    .first()
    .waitFor();
  await snap(stage, "dual-complete");
  await button(tech, "Back").click();
  await tech.getByRole("button", { name: /History/ }).click();
  for (const [id, label] of [
    [first, "Returned"],
    [second, "Completed"],
  ]) {
    await tech
      .locator(".ticket")
      .filter({ hasText: id })
      .filter({ hasText: label })
      .waitFor();
  }
  await snap(stage, "dual-history");
  await checkRejection("confirm", /Slot unavailable/);
  const record = {
    day,
    first,
    second,
    task: targets[win],
    losingTask: targets[1 - win],
    paired: true,
    at: new Date(),
    conflict: true,
    completed: true,
  };
  console.log(record);
  fs.writeFileSync(folder + "workflow.json", JSON.stringify(record, null, 2));
} finally {
  await browser.close();
}
