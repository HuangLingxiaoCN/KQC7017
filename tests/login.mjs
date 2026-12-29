import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import { findTask } from "./find-task.mjs";
const accounts = fs
  .readFileSync("README.md", "utf8")
  .split(/\r?\n/)
  .filter((r) => /^\| (Manager|Technician) \|/.test(r))
  .map((r) =>
    r
      .split("|")
      .slice(1, -1)
      .map((v) => v.trim()),
  );
assert.equal(accounts.length, 4);
const btn = (page, name) => page.getByRole("button", { name, exact: true });
const heading = (page, name) =>
  page.getByRole("heading", { name, exact: true });
export async function login(page, index, invalid = false) {
  const [, , email, password] = accounts[index];
  await page.locator('input[name="email"]').fill(email);
  await page
    .locator('input[name="password"]')
    .fill(invalid ? "invalid-demo-value" : password);
  await btn(page, "Sign in").click();
}
export async function verify(origin) {
  assert.equal(origin, "http://127.0.0.1:4189");
  const dir = "test-results/login-local";
  fs.mkdirSync(dir, { recursive: true });
  const checks = [];
  const pass = (id, label) => {
    checks.push({ id, label });
    console.log("PASS", id, label);
  };
  const call = async (name, data) => {
    const response = await fetch(origin + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify(data),
    });
    return { status: response.status, data: await response.json() };
  };
  const open = async (i) => {
    const [role, , email_input, password_input] = accounts[i];
    const result = await call("f3_sign_in", {
      email_input,
      password_input,
      required_role: role.toLowerCase(),
    });
    assert.equal(result.status, 200);
    assert.ok(result.data.session);
    return result.data.session;
  };
  const query = async (
    session_key,
    action = "dashboard",
    events_view = false,
    payload = {},
  ) => call("f3_session_api", { session_key, action, events_view, payload });
  const browser = await chromium.launch(
    process.platform === "win32" ? { channel: "chrome" } : {},
  );
  const context = await browser.newContext({
    viewport: { width: 1600, height: 960 },
  });
  context.setDefaultTimeout(9000);
  const outside = [],
    errors = [];
  await context.route("**/*", (r) => {
    if (new URL(r.request().url()).origin === origin) return r.continue();
    outside.push(new URL(r.request().url()).origin);
    return r.abort();
  });
  context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
  try {
    const stage = await context.newPage();
    await stage.goto(origin + "/#both");
    const desk = stage.frameLocator("#desktop"),
      phone = stage.frameLocator("#phone");
    await Promise.all(
      [desk, phone].map((p) => heading(p, "Sign in").waitFor()),
    );
    await stage.evaluate(() => document.fonts.ready);
    await stage.screenshot({ path: dir + "/login.png" });
    assert.equal(await desk.getByRole("table").count(), 0);
    assert.equal(await phone.locator(".ticket").count(), 0);
    pass("L01", "Both panes start at sign-in with no records");
    await login(desk, 0, true);
    await desk
      .getByRole("alert")
      .filter({ hasText: "Check your email" })
      .waitFor();
    await login(desk, 2);
    await desk
      .getByRole("alert")
      .filter({ hasText: "Check your email" })
      .waitFor();
    await login(phone, 1);
    await phone
      .getByRole("alert")
      .filter({ hasText: "Check your email" })
      .waitFor();
    pass("L02", "Bad password and both wrong-role combinations rejected");
    await login(desk, 0);
    await heading(desk, "Tasks").waitFor();
    await login(phone, 2);
    const loaded = async () =>
      Promise.all([
        heading(desk, "Tasks").waitFor(),
        phone.getByText("WO-000", { exact: true }).waitFor(),
        desk.getByText("Nadia Tan", { exact: true }).waitFor(),
        phone.getByText(/Electronics Lab · A. Lim/).waitFor(),
      ]);
    await loaded();
    await stage.reload();
    await loaded();
    await stage.screenshot({ path: dir + "/signed-in.png" });
    assert.equal(await desk.locator("button.alert").count(), 0);
    assert.equal(await desk.getByText(/Escalation/).count(), 0);
    assert.deepEqual(await phone.locator(".tabbar button").allTextContents(), [
      "My work",
      "Updates",
      "Profile",
    ]);
    const status = desk.getByRole("combobox", { name: "Status", exact: true });
    await status.selectOption("Overdue");
    await desk.getByText(/No tasks match/).waitFor();
    await status.selectOption("All states");
    assert.equal(
      await desk
        .getByRole("row")
        .filter({ hasText: /P-09|P-18|T-016|T-015/ })
        .count(),
      0,
    );
    assert.equal(await btn(desk, "New plan").count(), 0);
    await btn(desk, "New task").click();
    await heading(desk, "New task").waitFor();
    const hours = desk.getByLabel("Due date and time hour");
    assert.deepEqual(
      await hours.locator("option").allTextContents(),
      Array.from({ length: 13 }, (_, i) => String(i + 8).padStart(2, "0")),
    );
    await hours.selectOption("20");
    assert.deepEqual(
      await desk
        .getByLabel("Due date and time minute")
        .locator("option")
        .allTextContents(),
      ["00"],
    );
    await hours.selectOption("17");
    await desk
      .getByLabel("Instructions (optional)")
      .fill("Check signal stability");
    await btn(desk, "Create task").click();
    await desk.getByText("Check signal stability", { exact: true }).waitFor();
    await btn(desk, "Edit T-101").click();
    await desk.getByLabel("Instructions (optional)").fill("Inspect the probe");
    await desk
      .getByRole("combobox", { name: "Priority", exact: true })
      .selectOption("Urgent");
    await btn(desk, "Save changes").click();
    await desk.getByText("Inspect the probe", { exact: true }).waitFor();
    await btn(desk, "Assign technician").click();
    await btn(desk, "Preview booking").click();
    await btn(desk, "Confirm assignment").click();
    await phone.locator(".ticket").filter({ hasText: "T-101" }).waitFor();
    await phone
      .locator(".incoming")
      .filter({ hasText: "New work order" })
      .waitFor();
    await btn(phone, "Dismiss").click();
    await phone
      .locator(".ticket")
      .filter({ hasText: "T-101" })
      .getByText("Assigned", { exact: true })
      .waitFor();
    await phone
      .locator(".ticket")
      .filter({ hasText: "P-18" })
      .getByText("Scheduled", { exact: true })
      .waitFor();
    const work = await phone.locator(".ticket").allTextContents();
    assert.deepEqual(
      work.map((s) => s.match(/P-09|T-101|P-18/)[0]),
      ["P-09", "T-101", "P-18"],
    );
    await phone.locator(".ticket").filter({ hasText: "P-18" }).click();
    await phone.getByRole("heading", { name: /Work order WO-/ }).waitFor();
    await btn(phone, "Back").click();
    await btn(desk, "Back to tasks").click();
    await desk.getByRole("row").filter({ hasText: "T-101" }).waitFor();
    await btn(desk, "Edit T-101").click();
    assert(await desk.locator("select[name=asset]").isDisabled());
    await desk
      .getByLabel("Instructions (optional)")
      .fill("Updated probe instructions");
    await btn(desk, "Save changes").click();
    await desk
      .getByText("Updated probe instructions", { exact: true })
      .waitFor();
    await phone
      .locator(".incoming")
      .filter({ hasText: "Task updated" })
      .waitFor();
    await btn(phone, "Dismiss").click();
    await phone.locator(".ticket").filter({ hasText: "T-101" }).click();
    await phone
      .getByText("Updated probe instructions", { exact: true })
      .waitFor();
    await btn(phone, "Back").click();
    await btn(desk, "Back to tasks").click();
    const raj = await context.newPage();
    await raj.goto(origin + "/?client=phone");
    await login(raj, 3);
    await heading(raj, "My work").waitFor();
    for (const [who, from, to] of [
      ["T2", phone, raj],
      ["T1", raj, phone],
    ]) {
      await btn(desk, "Edit T-101").click();
      await desk.locator("select[name=technician]").selectOption(who);
      await btn(desk, "Save changes").click();
      await from
        .locator(".incoming")
        .filter({ hasText: "Task reassigned away" })
        .waitFor();
      await to
        .locator(".incoming")
        .filter({ hasText: "Task reassigned to you" })
        .waitFor();
      await from
        .locator(".ticket")
        .filter({ hasText: "T-101" })
        .waitFor({ state: "detached" });
      await to.locator(".ticket").filter({ hasText: "T-101" }).waitFor();
      await btn(desk, "Back to tasks").click();
    }
    await raj.close();
    stage.once("dialog", (d) => d.dismiss());
    await btn(desk, "Delete T-101").click();
    stage.once("dialog", (d) => d.accept());
    await btn(desk, "Delete T-101").click();
    await desk.getByText("T-101 deleted.", { exact: true }).waitFor();
    await phone
      .locator(".ticket")
      .filter({ hasText: "T-101" })
      .waitFor({ state: "detached" });
    await phone
      .locator(".incoming")
      .filter({ hasText: "Task deleted" })
      .waitFor();
    await btn(phone, "Dismiss").click();
    await phone.getByRole("button", { name: /Updates/ }).click();
    await phone
      .locator(".updates")
      .getByText(/Task deleted/)
      .waitFor();
    await btn(phone, "My work").click();
    await phone.getByRole("button", { name: /History/ }).click();
    await phone
      .locator(".ticket")
      .filter({ hasText: "T-101" })
      .getByText("Cancelled")
      .waitFor();
    await phone.getByRole("button", { name: /Active/ }).click();
    await stage.reload();
    await loaded();
    assert.equal(await btn(desk, "Edit T-101").count(), 0);
    pass(
      "CRUD",
      "Edit queued and assigned tasks, sync phone, dismiss and confirm delete, retain cancelled history after reload",
    );
    await btn(desk, "Plans").click();
    await btn(desk, "Details for P-09").click();
    await desk.getByText("Assigned · Overdue", { exact: true }).waitFor();
    await phone
      .locator(".ticket")
      .filter({ hasText: "WO-000" })
      .getByText("Scheduled · Overdue", { exact: true })
      .waitFor();
    await btn(desk, "Back to plans").click();
    await btn(desk, "Details for P-18").click();
    await heading(desk, "Plan details").waitFor();
    assert.equal(await btn(desk, "Assign").count(), 0);
    await phone
      .locator(".ticket")
      .filter({ hasText: "P-18" })
      .filter({ hasText: /WO-/ })
      .waitFor();
    assert.equal(
      await phone.locator(".ticket").filter({ hasText: "P-18" }).count(),
      1,
    );
    await btn(desk, "Plans").click();
    await btn(desk, "New plan").click();
    await heading(desk, "Maintenance plan").waitFor();
    await btn(desk, "Preview plan").click();
    await heading(desk, "Review before approval").waitFor();
    assert.equal(await desk.getByText(/Escalat|Reminder/).count(), 0);
    await btn(desk, "Tasks").click();
    await heading(desk, "Tasks").waitFor();
    pass(
      "MVP",
      "Independent task creation, plan visits, combined My work, overdue and plan preview",
    );
    pass(
      "L03",
      "Manager 1 and technician 1 retain separate sessions on reload",
    );
    const other = await context.newPage();
    await other.goto(origin + "/?client=desktop&person=1#plans");
    await heading(other, "Sign in").waitFor();
    await login(other, 1);
    await heading(other, "Maintenance plans").waitFor();
    await other.getByText("H. Wong", { exact: true }).waitFor();
    await btn(other, "Events").click();
    await heading(other, "External events").waitFor();
    assert.equal(await other.getByLabel("Fault ID").count(), 0);
    const category = other.locator("select[name=category]");
    assert.equal(await category.locator("option").count(), 7);
    await category.selectOption("Signal issue");
    await btn(other, "Send ticket").click();
    await other.getByText(/Ticket received · T-/).waitFor();
    await btn(other, "Plans").click();
    await heading(other, "Maintenance plans").waitFor();
    await other.getByText("H. Wong", { exact: true }).waitFor();
    await desk.getByText("Nadia Tan", { exact: true }).waitFor();
    pass("L04", "Manager 2 keeps identity on Events return despite person=1");
    await btn(phone, "Profile").click();
    await btn(phone, "Sign out").click();
    await heading(phone, "Sign in").waitFor();
    await heading(desk, "Tasks").waitFor();
    await login(phone, 3);
    await phone.getByText(/Electronics Lab · S. Raj/).waitFor();
    assert.equal(await phone.getByText("WO-000", { exact: true }).count(), 0);
    await btn(desk, "Sign out").click();
    await heading(desk, "Sign in").waitFor();
    await stage.reload();
    await heading(desk, "Sign in").waitFor();
    await phone.getByText(/Electronics Lab · S. Raj/).waitFor();
    pass("L05", "Sign-out is independent and technician 2 cannot see WO-000");
    await login(desk, 0);
    await heading(desk, "Tasks").waitFor();
    assert.equal(
      await desk.getByRole("heading", { name: "Availability" }).count(),
      0,
    );
    await findTask(desk, "T-014");
    await btn(
      desk.getByRole("row").filter({ hasText: "T-014" }),
      "Assign",
    ).click();
    await heading(desk, "Assign technician").waitFor();
    assert.equal(await desk.locator(".split .slots button").count(), 12);
    const snap = (await query(await open(0))).data;
    const cycle = snap.plans.find((p) => p.id === "P-18");
    await desk.getByLabel("Booking date").fill(cycle.next_due);
    assert(await btn(desk, "17:00").isDisabled());
    assert(await btn(desk, "18:00").isEnabled());
    await desk.getByLabel("Start hour", { exact: true }).selectOption("17");
    assert(await btn(desk, "Preview booking").isDisabled());
    await desk.getByText(/Scheduled maintenance · WO/).waitFor();
    await btn(desk.locator(".split"), "19:00").click();
    assert.equal(
      await desk.getByLabel("End hour", { exact: true }).inputValue(),
      "20",
    );
    assert.equal(
      await desk.getByLabel("Working deadline hour").inputValue(),
      "20",
    );
    await desk.locator(".split select[name=technician]").selectOption("T2");
    assert(await btn(desk, "17:00").isEnabled());
    await btn(desk, "Preview booking").click();
    await btn(desk, "Confirm assignment").click();
    await phone.locator(".incoming").waitFor();
    await phone.locator(".incoming button").first().click();
    await phone
      .getByRole("heading", { name: /Work order WO-/ })
      .first()
      .waitFor();
    pass(
      "L06",
      "New order reached the signed-in technician after manager confirmation",
    );
    const mobile = await context.newPage();
    for (const width of [320, 390]) {
      await mobile.setViewportSize({ width, height: 790 });
      await mobile.goto(origin + "/?client=phone&person=1#work/T-016/WO-000");
      await heading(mobile, "Sign in").waitFor();
      assert.ok(
        await mobile.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      if (width === 390) await mobile.screenshot({ path: dir + "/mobile.png" });
    }
    await login(mobile, 3);
    await mobile
      .getByText("This record is unavailable for your account.")
      .waitFor();
    pass(
      "L07",
      "320/390 px sign-in fits and another technician’s deep link is denied",
    );
    assert.equal((await query("invalid")).status, 401);
    const t = await open(2),
      m = await open(0);
    assert.equal((await query(t, "dashboard", true)).status, 403);
    assert.equal((await query(t, "activity")).status, 403);
    assert.equal((await query(m, "activity", true)).status, 403);
    const activity = await query(m, "activity");
    assert.equal(activity.status, 200);
    assert(
      activity.data.some(
        (e) => e.action === "F2 ticket received" && e.actor_id === "M2",
      ),
    );
    assert(
      activity.data.some(
        (e) => e.action === "Task deleted" && e.actor_id === "M1",
      ),
    );
    assert.equal(
      (await query(t, "save_draft", false, { proposal: {} })).status,
      403,
    );
    assert.equal((await query(m, "review")).status, 403);
    assert.equal(
      (await query(m, "dashboard", true)).data.user.role,
      "integration",
    );
    assert.equal((await query(t)).data.user.id, "T1");
    assert.equal((await query(t, "sign_out")).status, 200);
    assert.equal((await query(t)).status, 401);
    pass(
      "L08",
      "Invalid and revoked sessions denied, role checks applied to writes and Events",
    );
    assert.deepEqual(outside, []);
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      dir + "/checks.json",
      JSON.stringify({ at: new Date().toISOString(), checks }, null, 2),
    );
  } finally {
    await browser.close();
  }
}
