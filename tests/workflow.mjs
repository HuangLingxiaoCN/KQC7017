import { browser, enter, errors, snap } from "./pages.mjs";
import { login } from "../scripts/client.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
const button = (p, name) => p.getByRole("button", { name, exact: true });
try {
  const [a, b, tech, bridge] = await Promise.all([
    enter("QM1"),
    enter("QM2"),
    enter("QT2", true),
    enter("QFX"),
  ]);
  const fx = await login("QFX");
  const today = (await fx()).today,
    tag = Date.now().toString(36);
  const day = new Date(
    Date.parse(today) + 86400000 * (2 + Math.floor(Math.random() * 16)),
  )
    .toISOString()
    .slice(0, 10);
  const create = async (suffix) =>
    (
      await fx("fault", {
        id: tag + suffix,
        category: "Probe fault",
        asset: "QA-OSC",
        priority: "High",
        target: day + "T17:00+08:00",
      })
    ).id;
  const targets = await Promise.all([create("a"), create("b")]);
  async function preview(page, id, rework = false) {
    const row = page.getByRole("row").filter({ hasText: id });
    await button(row, rework ? "Reassign" : "Assign").click();
    await page.locator(".split select").selectOption("QT2");
    await page.locator(".split input[type=date]").fill(day);
    if (rework) await button(page, "13:00").click();
    await button(page, "Preview booking").click();
    await button(page, "Confirm assignment").waitFor();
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
  await snap(loser, "conflict");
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
  await tech.getByText(first, { exact: true }).waitFor();
  await button(tech, "View work order").first().click();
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
  await button(winner, "Back to queue").click();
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
  await snap(winner, "complete");
  await snap(tech, "complete-phone");
  assert.deepEqual(errors, []);
  const record = {
    day,
    first,
    second,
    task: targets[win],
    at: new Date(),
    conflict: true,
    completed: true,
  };
  console.log(record);
  fs.writeFileSync(
    "test-results/workflow.json",
    JSON.stringify(record, null, 2),
  );
} finally {
  await browser.close();
}
