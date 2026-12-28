import { chromium } from "playwright";

import fs from "node:fs";
import assert from "node:assert/strict";

const url = process.env.F3_URL || "https://huanglingxiaocn.github.io/KQC7017/";
if (
  ![
    "https://huanglingxiaocn.github.io/KQC7017/",
    "http://localhost:4173/",
    "http://127.0.0.1:4173/",
  ].includes(url)
)
  throw Error("Unexpected test host");
const folder = "test-results/";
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
async function enter(id, mobile = false) {
  const page = await browser.newPage({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 960 },
    isMobile: mobile,
    hasTouch: mobile,
  });
  page.setDefaultTimeout(18000);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("Page error", e.message);
  });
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
  stage.on("pageerror", (e) => errors.push(e.message));
  stage.setDefaultTimeout(20000);
  const link = new URL(url);
  if (manager.startsWith("Q")) link.searchParams.set("lab", "QA");
  if (manager.endsWith("2")) link.searchParams.set("desktop", "2");
  if (technician.endsWith("2")) link.searchParams.set("phone", "2");
  await stage.goto(link.href);
  const web = stage.frameLocator("#desktop"),
    phone = stage.frameLocator("#phone");
  await Promise.all([ready(web), ready(phone, true)]);
  await web.getByRole("heading", { name: "Task queue" }).waitFor();
  await phone.getByRole("heading", { name: "My work" }).waitFor();
  return { stage, web, phone };
}
export { browser, enter, errors, notes, ok, snap, url, folder, pair };
