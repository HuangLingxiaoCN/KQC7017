import { chromium } from "playwright";
import { login } from "./login.mjs";
import assert from "node:assert/strict";
const host = process.argv[2]?.startsWith("http")
  ? process.argv[2]
  : "http://127.0.0.1:4189";
assert.match(host, /^http:\/\/127\.0\.0\.1:(4173|4189)$/);
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "chrome" } : {},
);
try {
  for (const mobile of [false, true]) {
    const p = await browser.newPage({
      viewport: { width: mobile ? 390 : 1040, height: 900 },
    });
    p.setDefaultTimeout(7000);
    await p.route("**/rpc/f3_session_api", async (r) => {
      const d = await (await r.fetch()).json();
      if (d.tasks) {
        const sample = d.tasks;
        d.tasks = [
          "Normal",
          "High",
          "High",
          "Normal",
          "High",
          "Urgent",
          "Normal",
          "Urgent",
        ].map((priority, i) => ({
          ...sample[i % sample.length],
          priority,
          id: "T-10" + i,
          plan_id: mobile && i === 0 ? "P-09" : null,
          original_plan_id: null,
          state: mobile
            ? "Assigned"
            : ["Assigned", "Pending verification", "Queued", "Rework required"][
                i % 4
              ],
          original_due_at: "2030-02-0" + (i + 1) + "T17:00+08:00",
        }));
        d.orders = d.tasks
          .map((t, i) => ({
            id: "WO-00" + i,
            task_id: t.id,
            technician_name: "A. Lim",
            due_at: t.original_due_at,
            ended_at: i > 5 ? t.original_due_at : null,
          }))
          .filter((o, i) => mobile || i === 0);
        d.updates = [];
        d.events = [];
      }
      await r.fulfill({ json: d });
    });
    await p.goto(host + "/?client=" + (mobile ? "phone" : "desktop"));
    await login(p, mobile ? 2 : 0);
    const sort = p.getByRole("combobox", { name: "Sort by", exact: true });
    await sort.waitFor();
    const ids = () =>
      p
        .locator(mobile ? ".ticket .code" : ".task-table button.code")
        .allTextContents();
    const prefix = mobile ? "WO-00" : "T-10";
    const check = async (order) =>
      assert.deepEqual(
        await ids(),
        order.split("").map((i) => prefix + i),
      );
    await check(mobile ? "012345" : "01234");
    if (!mobile) await p.getByRole("button", { name: "Next page" }).click();
    await sort.selectOption("highest");
    await check(mobile ? "512403" : "57124");
    assert.deepEqual(await sort.locator("option").allTextContents(), [
      "Date",
      "Priority",
    ]);
    if (mobile) {
      await p.getByRole("button", { name: /History/ }).click();
      await check("67");
      assert.equal(await sort.count(), 0);
      await p.getByRole("button", { name: /Active/ }).click();
      await check("512403");
    } else {
      await p
        .getByRole("combobox", { name: "Priority", exact: true })
        .selectOption("High");
      await check("124");
      await p
        .getByRole("combobox", { name: "Status", exact: true })
        .selectOption("Queued");
      await check("2");
      await p.getByRole("button", { name: "Clear", exact: true }).click();
      await check("57124");
    }
    await sort.selectOption("earliest");
    await check(mobile ? "012345" : "01234");
    for (const width of mobile
      ? [390, 320]
      : [1190, 1040, 1001, 951, 825, 801, 390, 340]) {
      await p.setViewportSize({ width, height: 900 });
      assert(
        await p.evaluate(() => document.body.scrollWidth <= innerWidth + 1),
      );
      if (host.endsWith("4173") && [390, 1040, 801].includes(width))
        await p.screenshot({
          path: "tmp/" + (mobile ? "phone" : "tasks") + width + ".png",
        });
    }
    console.log(
      "PASS",
      mobile
        ? "Active-only sort and unchanged History"
        : "Priority filter, combined filters, clear and global pagination sort",
    );
    await p.close();
  }
} finally {
  await browser.close();
}
