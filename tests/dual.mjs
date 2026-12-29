import { pair, snap, checkClean, browser } from "./pages.mjs";
import { login } from "./login.mjs";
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
  await button(web, "Plans").click();
  await button(web, "New plan").click();
  await button(stage, "Side by side").click();
  await web.getByRole("heading", { name: "Maintenance plan" }).waitFor();
  await phone.getByRole("heading", { name: "Work order WO-000" }).waitFor();
  await button(phone, "Back").click();
  await button(phone, "Profile").click();
  await phone.getByRole("heading", { name: "Profile" }).waitFor();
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
  await button(phone, "Sign out").click();
  await login(phone, 3);
  await phone
    .getByText(/S. Raj/)
    .first()
    .waitFor();
  await web.getByRole("heading", { name: "Tasks" }).waitFor();
  await button(web, "Sign out").click();
  await login(web, 1);
  await web.getByRole("heading", { name: "Tasks" }).waitFor();
  await button(web, "Events").click();
  await web.getByRole("heading", { name: "External events" }).waitFor();
  await button(web, "Tasks").click();
  await web.getByRole("heading", { name: "Tasks" }).waitFor();
  await web.getByText("H. Wong", { exact: true }).waitFor();
  assert.equal(await phone.locator("input[type=password]").count(), 0);
  await button(phone, "Profile").click();
  await button(phone, "Sign out").click();
  await button(web, "Sign out").click();
  for (const pane of [web, phone])
    await pane.getByRole("heading", { name: "Sign in" }).waitFor();
  checkClean();
  console.log(
    "PASS manual sign-in, three modes, reload, independent sessions, events and sign-out",
  );
} finally {
  await browser.close();
}
