import { chromium } from "playwright";
import { login } from "./login.mjs";

import fs from "node:fs";
import assert from "node:assert/strict";

const url = process.env.F3_URL || "https://huanglingxiaocn.github.io/KQC7017/";
if (
  ![
    "https://huanglingxiaocn.github.io/KQC7017/",
    "http://localhost:4173/",
    "http://127.0.0.1:4173/",
    "http://127.0.0.1:4189/",
  ].includes(url)
)
  throw Error("Unexpected test host");
const folder = process.env.F3_RESULTS_DIR
  ? process.env.F3_RESULTS_DIR + "/"
  : "test-results/";
fs.mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === "win32" ? { channel: "chrome" } : {}),
});
const notes = [],
  errors = [];
const ok = (test, detail) => {
  notes.push({ test, detail });
  console.log(test, detail);
};
const snap = async (p, name) => {
  const width = await p.evaluate(
    () => document.documentElement.scrollWidth - innerWidth,
  );
  assert(width <= 1, "horizontal overflow " + width);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: folder + name + ".png", fullPage: true });
};
// Chrome also reports an HTTP 400 in the console for the two negative
// cases. Verify the exact RPC, response and count alongside its diagnostic.
const rejections = [];
const diagnostics = [];
export async function checkRejection(action, reason) {
  assert.equal(rejections.length, 1);
  const { response, body } = rejections[0];
  assert.equal(response.request().postDataJSON().action, action);
  const { message } = await body;
  assert.match(message, reason);
  assert.deepEqual(errors, []);
  assert.deepEqual(diagnostics, [response.url()]);
  console.log("Expected RPC rejection", action, response.status(), message);
}
export function checkClean() {
  assert.deepEqual(errors, []);
  assert.deepEqual(diagnostics, []);
  assert.equal(rejections.length, 0);
}
function watch(page) {
  page.on("response", (r) => {
    if (r.status() === 400 && r.url().endsWith("/rpc/f3_demo_api"))
      rejections.push({ response: r, body: r.json() });
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    if (
      /^Failed to load resource: the server responded with a status of 400 /.test(
        msg.text(),
      ) &&
      msg.location().url.endsWith("/rpc/f3_demo_api")
    ) {
      diagnostics.push(msg.location().url);
    } else errors.push(msg.text());
  });
}
async function enter(id, mobile = false) {
  const page = await browser.newPage({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 960 },
    isMobile: mobile,
    hasTouch: mobile,
  });
  page.setDefaultTimeout(18000);
  watch(page);
  page.on("response", (r) => {
    if (r.url().includes("/assets/index-") && r.url().endsWith(".js"))
      console.log("bundle", r.url().split("/").pop());
  });
  const link = new URL(url);
  if (!mobile)
    link.searchParams.set("client", id.endsWith("FX") ? "events" : "desktop");
  if (id.startsWith("Q")) link.searchParams.set("lab", "QA");
  if (id.endsWith("2")) link.searchParams.set("person", "2");
  await page.goto(link.href, { waitUntil: "domcontentloaded" });
  await ready(page, mobile);
  return page;
}
async function ready(page, mobile = false) {
  await page
    .getByText(mobile ? "Live" : "Live updates", { exact: true })
    .waitFor();
  assert.equal(
    await page.locator("input[type=email],input[type=password]").count(),
    0,
  );
}
async function pair(manager, technician) {
  const stage = await browser.newPage({
    viewport: { width: 1600, height: 960 },
  });
  watch(stage);
  stage.setDefaultTimeout(20000);
  const link = new URL(url);
  if (manager.startsWith("Q")) link.searchParams.set("lab", "QA");
  if (manager.endsWith("2")) link.searchParams.set("desktop", "2");
  if (technician.endsWith("2")) link.searchParams.set("phone", "2");
  await stage.goto(link.href);
  const web = stage.frameLocator("#desktop"),
    phone = stage.frameLocator("#phone");
  if (manager === "M1" && technician === "T1") {
    for (const pane of [web, phone]) {
      await pane.getByRole("heading", { name: "Sign in" }).waitFor();
      assert.equal(await pane.locator("input[name=email]").inputValue(), "");
      assert.equal(await pane.locator("input[name=password]").inputValue(), "");
      assert.equal(await pane.locator("form button").count(), 2);
    }
    // The two frames share one keyboard focus.
    await login(web, 0);
    await web.getByRole("heading", { name: "Tasks" }).waitFor();
    await login(phone, 2);
  }
  await Promise.all([ready(web), ready(phone, true)]);
  await web.getByRole("heading", { name: "Tasks" }).waitFor();
  await phone.getByRole("heading", { name: "My work" }).waitFor();
  return { stage, web, phone };
}
export { browser, enter, notes, ok, snap, url, folder, pair };
