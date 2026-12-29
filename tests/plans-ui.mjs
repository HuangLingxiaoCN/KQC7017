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
  await btn("New plan").click();
  await btn("Preview plan").click();
  await btn("Approve").click();
  const row = active.locator(".list").first();
  await row.waitFor();
  const id = (await row.innerText()).match(/P-\d+/)[0];
  await btn("Revise", row).click();
  const date = await page.getByLabel("First due date").inputValue();
  await page.getByLabel("Interval (months)").fill("3");
  await btn("Preview plan").click();
  await btn("Approve").click();
  await row.waitFor();
  assert((await row.innerText()).includes(id));
  assert((await row.innerText()).includes("Every 3 months"));
  assert((await row.innerText()).includes(date));
  assert.equal(await active.locator(".list").count(), existing + 1);
  assert.equal(await history.locator(".list").count(), 0);
  await confirmClick(btn("Delete " + id));
  await btn("History").click();
  await btn("Restore " + id).waitFor();
  await page.reload();
  await btn("History").click();
  await confirmClick(btn("Restore " + id));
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
      "Task queue",
      "Plans",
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
    await btn("Task queue", nav).click();
    await page.getByRole("heading", { name: "Task queue" }).waitFor();
    await page
      .getByText(person === "1" ? "Nadia Tan" : "H. Wong", { exact: true })
      .waitFor();
    assert.equal(
      await nav.locator('[aria-current="true"]').innerText(),
      "Task queue",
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
