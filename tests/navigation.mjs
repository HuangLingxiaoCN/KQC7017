import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { browser, enter, checkClean } from "./pages.mjs";
import { demo } from "./demo.mjs";

const qa = demo("QM1");
const endpoint = "**/rest/v1/rpc/f3_demo_api";
const matches = (action) => (req) =>
  req.url().endsWith("/rpc/f3_demo_api") &&
  req.postDataJSON()?.action === action;
let id;
try {
  const page = await enter("QM1");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const months = page.getByLabel("Interval (months)");
  const edit = button("Edit draft").first();
  const save = button("Save draft");
  const hash = () => new URL(page.url()).hash;
  const before = (await qa()).drafts;
  const draft = async () => (await qa()).drafts.find((d) => d.id === id);
  await button("Plans").click();
  await button("New plan").click();
  assert.equal(await months.inputValue(), "6");
  const created = page.waitForResponse((r) =>
    matches("save_draft")(r.request()),
  );
  await save.click();
  id = (await (await created).json()).id;
  assert(id && !before.some((d) => d.id === id));
  await page.getByText("Draft saved.", { exact: true }).waitFor();
  assert.equal((await qa()).drafts[0].id, id);
  await edit.click();
  await months.fill("9");
  assert.equal(hash(), "#draft/" + id);

  // Click in the very first DOM notification containing the success toast.
  await page.evaluate(() => {
    const watcher = new MutationObserver(() => {
      if (
        document.querySelector("[role=status]")?.textContent !== "Draft saved."
      )
        return;
      const edit = [...document.querySelectorAll("button")].find(
        (b) => b.textContent === "Edit draft",
      );
      if (!edit) return;
      watcher.disconnect();
      window.reopened = true;
      edit.click();
    });
    watcher.observe(document.body, { childList: true, subtree: true });
  });
  const gate = Promise.withResolvers();
  let held = 0;
  await page.route(endpoint, async (route) => {
    if (matches("dashboard")(route.request())) {
      held++;
      await gate.promise;
    }
    await route.continue();
  });
  try {
    const saved = page.waitForResponse((r) =>
      matches("save_draft")(r.request()),
    );
    await save.click();
    assert.equal((await (await saved).json()).id, id);
    const another = page.waitForRequest(matches("dashboard"));
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await another;
    await delay(350);
    assert(held >= 2, "Expected overlapping dashboard reads");
    assert.equal(hash(), "#draft/" + id);
    assert(await save.isDisabled());
    assert.equal(await page.getByRole("status").count(), 0);
  } finally {
    gate.resolve();
  }
  await page.waitForFunction(() => window.reopened);
  await page.waitForURL("**#draft/" + id);
  await page.unroute(endpoint);
  assert.equal(await months.inputValue(), "9");
  const saved = await draft();
  assert.equal(saved.proposal.months, "9");
  console.log("PASS 6 -> 9, delayed reads, immediate Edit draft");

  const change = async (value) =>
    qa("save_draft", {
      id,
      draft_updated_at: (await draft()).updated_at,
      proposal: { ...saved.proposal, months: value },
    });
  await change("10");
  await button("Refresh").click();
  await page.waitForFunction(
    () => document.querySelector("input[max='120']")?.value === "10",
  );
  await months.fill("11");
  await change("12");
  const read = page.waitForResponse((r) => matches("dashboard")(r.request()));
  await button("Refresh").click();
  await (await read).finished();
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  assert.equal(await months.inputValue(), "11");
  page.once("dialog", (d) => d.accept());
  await button("Back to plans").click();
  await edit.click();
  assert.equal(await months.inputValue(), "12");
  assert.equal(hash(), "#draft/" + id);
  console.log("PASS pristine reload, dirty edit preserved, reopen latest");

  await button("Back to plans").click();
  assert.equal((await qa()).drafts[0].id, id);
  page.once("dialog", (d) => d.accept());
  let deletes = 0;
  // Simulate a broken dashboard payload, without failing the committed write.
  await page.route(endpoint, async (route) => {
    const req = route.request();
    if (matches("delete_draft")(req)) {
      assert.equal(req.postDataJSON().payload.id, id);
      deletes++;
    }
    if (deletes && matches("dashboard")(req))
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: "{",
      });
    await route.continue();
  });
  await button("Delete draft").first().click();
  await page.getByRole("alert").filter({ hasText: "Draft deleted." }).waitFor();
  assert.equal(await edit.count(), 0);
  await page.unroute(endpoint);
  page.on("request", (req) => {
    if (matches("delete_draft")(req)) deletes++;
  });
  await button("Retry").click();
  await button("New plan").waitFor();
  assert.equal(await button("Edit draft").count(), before.length);
  assert.equal(deletes, 1);
  assert.equal(await draft(), undefined);
  id = undefined;
  console.log("PASS delete, read failure, Retry and QA cleanup");

  // Simulate approval of a revision so the shared QA schedule stays intact.
  const snapshot = await qa();
  const old = snapshot.plans.find((p) => !p.active_to);
  assert(old);
  const revised = { ...old, revision: old.revision + 1, months: 9 };
  let approved = false;
  await page.route(endpoint, async (route) => {
    const req = route.request();
    if (matches("preview_plan")(req) || matches("approve")(req)) {
      approved = matches("approve")(req);
      return route.fulfill({ json: [{ ...revised, due: revised.next_due }] });
    }
    if (approved && matches("dashboard")(req)) {
      await delay(400);

      return route.fulfill({
        json: {
          ...snapshot,
          plans: snapshot.plans.map((p) => (p.id === old.id ? revised : p)),
        },
      });
    }
    await route.continue();
  });
  await page
    .locator(".list")
    .filter({ hasText: old.id })
    .getByText("Revise")
    .click();
  await months.fill("9");
  await button("Preview plan").click();
  await button("Approve").click();
  await delay(150);
  assert.equal(hash(), "#revise/" + old.id);
  assert(await button("Approve").isDisabled());
  await page.waitForURL("**#plans");
  await page
    .getByText("Updated " + old.id + " · next due " + revised.next_due)
    .waitFor();
  assert.equal(
    await page
      .locator(".list")
      .filter({ hasText: old.id + " ·" })
      .count(),
    1,
  );
  assert.match(
    await page.locator(".list").filter({ hasText: revised.id }).innerText(),
    /Every 9 months/,
  );
  console.log("PASS delayed approval, in-place plan update");
  checkClean();
} finally {
  await browser.close();
  const remaining = id && (await qa()).drafts.find((d) => d.id === id);
  if (remaining)
    await qa("delete_draft", { id, draft_updated_at: remaining.updated_at });
}
