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
    await heading(desk, "Task queue").waitFor();
    await login(phone, 2);
    const loaded = async () =>
      Promise.all([
        heading(desk, "Task queue").waitFor(),
        phone.getByText("WO-000", { exact: true }).waitFor(),
        desk.getByText("Nadia Tan", { exact: true }).waitFor(),
        phone.getByText(/Electronics Lab · A. Lim/).waitFor(),
      ]);
    await loaded();
    await stage.reload();
    await loaded();
    await stage.screenshot({ path: dir + "/signed-in.png" });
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
    await btn(other, "Plans").click();
    await heading(other, "Maintenance plans").waitFor();
    await other.getByText("H. Wong", { exact: true }).waitFor();
    await desk.getByText("Nadia Tan", { exact: true }).waitFor();
    pass("L04", "Manager 2 keeps identity on Events return despite person=1");
    await btn(phone, "Profile").click();
    await btn(phone, "Sign out").click();
    await heading(phone, "Sign in").waitFor();
    await heading(desk, "Task queue").waitFor();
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
    await heading(desk, "Task queue").waitFor();
    await findTask(desk, "T-014");
    await btn(
      desk.getByRole("row").filter({ hasText: "T-014" }),
      "Assign",
    ).click();
    await desk.locator(".split select").selectOption("T2");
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
