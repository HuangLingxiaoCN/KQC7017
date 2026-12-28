import { chromium } from "playwright";
import { login, accounts } from "../scripts/client.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
import Papa from "papaparse";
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
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Sign in" }).waitFor();
  if (id === "M1") await snap(page, "login");
  await page.locator("[name=email]").fill(accounts[id].email);
  await page.locator("[name=password]").fill(accounts[id].password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator("header strong").waitFor();
  await page.getByText("Live updates", { exact: true }).waitFor();
  return page;
}

export { browser, enter, errors, notes, ok, snap, url, folder };
