import { pair, snap, errors, browser } from "./pages.mjs";
import assert from "node:assert/strict";
try {
  const { stage, web, phone } = await pair("M1", "T1");
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  await snap(stage, "dual");
  await phone.locator(".ticket").filter({ hasText: "WO-000" }).click();
  await phone.getByRole("heading", { name: "Work order WO-000" }).waitFor();
  await button(stage, "Phone").click();
  await snap(stage, "phone-focus");
  await button(stage, "Desktop").click();
  await button(web, "New plan").click();
  await button(stage, "Side by side").click();
  await web.getByRole("heading", { name: "Maintenance plan" }).waitFor();
  await phone.getByRole("heading", { name: "Work order WO-000" }).waitFor();
  await button(phone, "Back").click();
  await phone.locator(".tabbar button").filter({ hasText: "Alerts" }).click();
  await phone.getByRole("heading", { name: "Alerts" }).waitFor();
  await stage.locator("#home").click();
  await phone.getByRole("heading", { name: "My work" }).waitFor();
  await stage.reload();
  await web.getByText("Live updates", { exact: true }).waitFor();
  await phone.getByText("Live", { exact: true }).waitFor();
  await stage.setViewportSize({ width: 1366, height: 710 });
  await snap(stage, "laptop");
  for (const pane of [web, phone]) {
    assert(
      await pane
        .locator("html")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      "Unexpected pane overflow",
    );
  }
  await button(stage, "Full screen").click();
  await stage.locator("#exit").waitFor();
  await stage.locator("#exit").focus();
  await stage.locator("#exit").click();
  await button(stage, "Full screen").waitFor();
  await button(phone, "Profile").click();
  await phone.getByLabel("Demo technician").selectOption("2");
  await phone
    .getByText(/S. Raj/)
    .first()
    .waitFor();
  await web.getByRole("heading", { name: "Task queue" }).waitFor();
  await web.getByLabel("Demo manager").selectOption("2");
  await web.getByRole("heading", { name: "Task queue" }).waitFor();
  await button(web, "Events").click();
  await web.getByRole("heading", { name: "External events" }).waitFor();
  await button(web, "Task queue").click();
  await web.getByRole("heading", { name: "Task queue" }).waitFor();
  assert.equal(await web.getByLabel("Demo manager").inputValue(), "2");
  assert.equal(await phone.locator("input[type=password]").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS direct access, three modes, reload, independent personas and events",
  );
} finally {
  await browser.close();
}
