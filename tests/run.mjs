// Disposable PostgreSQL. Only the identity provider is stubbed. All F3 SQL is unchanged.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync, spawn } from "node:child_process";
import { createServer } from "node:net";
const { platform, arch } = process;
const binary = {
  ...(await import(
    "@embedded-postgres/" +
      (platform === "win32" ? "windows" : platform) +
      "-" +
      arch
  )),
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kqc7017-pg-"));
const file = path.join(dir, "pw");
const data = path.join(dir, "data");
const password = randomBytes(24).toString("hex");
const port = await new Promise((resolve, reject) => {
  const server = createServer()
    .on("error", reject)
    .listen(0, "127.0.0.1", () => {
      const p = server.address().port;
      server.close(() => resolve(p));
    });
});
const invoke = (exe, args) => {
  const r = spawnSync(exe, args, {
    cwd: dir,
    encoding: "utf8",
    windowsHide: true,
    timeout: 45000,
    stdio: args.at(-1) === "start" ? "ignore" : "pipe",
  });
  if (r.status !== 0) throw Error(String(r.error || "") + r.stdout + r.stderr);
};
let started = false,
  child;
const pool = new pg.Pool({
  host: "127.0.0.1",
  port,
  user: "postgres",
  password,
  database: "postgres",
});
try {
  // PostgreSQL on Windows may interpret non-ASCII installation paths in the system code page.
  if (platform === "win32" && /[^\x00-\x7F]/.test(binary.initdb)) {
    const native = path.join(dir, "native");
    fs.cpSync(path.dirname(path.dirname(binary.initdb)), native, {
      recursive: true,
    });
    for (const k of ["initdb", "pg_ctl"])
      binary[k] = path.join(native, "bin", k + ".exe");
  }
  fs.writeFileSync(file, password + "\n", { mode: 0o600 });
  invoke(binary.initdb, [
    "-D",
    "data",
    "--no-sync",
    "--locale=C",
    "--encoding=UTF8",
    "--auth=scram-sha-256",
    "--pwfile=pw",
    "-U",
    "postgres",
  ]);
  fs.unlinkSync(file);
  if (platform === "win32") {
    // Use relative paths on restricted Windows profiles and avoid a detached service.
    child = spawn(
      path.join(path.dirname(binary.pg_ctl), "postgres.exe"),
      [
        "-D",
        "data",
        "-h",
        "127.0.0.1",
        "-p",
        String(port),
        "-c",
        "log_min_messages=fatal",
      ],
      { cwd: dir, windowsHide: true, stdio: "inherit" },
    );
    started = true;
    for (let i = 0; i < 80; i++) {
      try {
        await pool.query("select 1");
        break;
      } catch (e) {
        if (i === 79 || child.exitCode != null) throw e;
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  } else {
    invoke(binary.pg_ctl, [
      "-D",
      data,
      "-l",
      path.join(dir, "server.log"),
      "-o",
      "-h 127.0.0.1 -p " + port,
      "-w",
      "start",
    ]);
    started = true;
  }
  const q = (...args) => pool.query(...args);
  await q(`create schema auth;create role authenticated;create role anon;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;`);
  for (const f of fs.readdirSync("supabase/migrations").sort()) {
    if (f.includes("_cron")) continue;
    await q(fs.readFileSync("supabase/migrations/" + f, "utf8"));
  }
  await q(fs.readFileSync("supabase/seed.sql", "utf8"));
  const testMode =
    process.argv.includes("--plans-local") ||
    process.argv.includes("--check-login");
  if (testMode || process.argv.includes("--local")) {
    const { serveLocal } = await import("../scripts/local.mjs");
    await serveLocal(pool, testMode);
  } else await runChecks(q);
} finally {
  await pool.end();
  if (child) {
    if (child.exitCode == null && !child.signalCode) {
      child.kill();
      await new Promise((r) => child.once("exit", r));
    }
  } else if (started)
    invoke(binary.pg_ctl, ["-D", data, "-m", "fast", "-w", "stop"]);
  if (
    path.dirname(dir) === os.tmpdir() &&
    path.basename(dir).startsWith("kqc7017-pg-")
  )
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}

async function runChecks(q) {
  const demoClient = await pool.connect();
  try {
    await demoClient.query("set role anon");
    const demo = async (id, action = "dashboard", data = {}) =>
      (
        await demoClient.query("select public.f3_demo_api($1,$2,$3) as r", [
          id,
          action,
          data,
        ])
      ).rows[0].r;
    await assert.rejects(demo("M1"), /permission denied/);
    await assert.rejects(
      demoClient.query("select * from f3_demo.assessor_accounts"),
      /permission denied/,
    );
    await assert.rejects(
      demoClient.query("select public.f3_session_api('invalid','dashboard')"),
      /Sign in required/,
    );
    await assert.rejects(
      demoClient.query("select public.f3_api('dashboard')"),
      /permission denied/,
    );
    await assert.rejects(
      demoClient.query("select * from f3_demo.staff"),
      /permission denied/,
    );
    console.log(
      "PASS anonymous access denied on private, legacy and session APIs",
    );
    // The remaining direct calls exercise internal workflow functions as the test owner.
    await demoClient.query("reset role");
    // Advance the test timestamps in a rolled-back transaction, without sleeping.
    await demoClient.query("begin");
    try {
      const [, , , email, password] = fs
        .readFileSync("README.md", "utf8")
        .split(/\r?\n/)
        .find((line) => line.startsWith("| Manager |"))
        .split("|")
        .map((field) => field.trim());
      const query = async (sql, values) =>
        (await demoClient.query(sql, values)).rows[0]?.r;
      const attempt = (value) =>
        query("select public.f3_sign_in($1,$2,'manager') as r", [email, value]);
      for (let i = 0; i < 5; i++)
        assert((await attempt("bad-demo-value")).denied);
      assert((await attempt(password)).denied);
      assert(
        await query(
          "select retry_at between now() + interval '25 seconds' and clock_timestamp() + interval '30 seconds' as r from f3_demo.assessor_accounts where email=$1",
          [email],
        ),
      );
      await query(
        "update f3_demo.assessor_accounts set retry_at=now()-interval '1 second' where email=$1",
        [email],
      );
      const { session } = await attempt(password);
      const dashboard = () =>
        query("select public.f3_session_api($1,'dashboard') as r", [session]);
      assert.equal((await dashboard()).user.role, "manager");
      await query("update f3_demo.staff set active=false where id='M1'");
      assert((await attempt(password)).denied);
      await query("savepoint disabled");
      await assert.rejects(dashboard(), /Sign in required/);
      await query("rollback to disabled");
      await query("update f3_demo.staff set active=true where id='M1'");
      assert.equal((await dashboard()).user.role, "manager");
      await query(
        "update f3_demo.assessor_sessions set expires_at=now()-interval '1 second'",
      );
      await assert.rejects(dashboard(), /Sign in required/);
      console.log(
        "PASS cooldown, recovery, disabled account and session expiry",
      );
    } finally {
      await demoClient.query("rollback");
    }
    assert.equal((await demo("M1")).user.role, "manager");
    assert.equal((await demo("T1")).orders[0].id, "WO-000");
    assert.equal((await demo("T2")).orders.length, 0);
    await assert.rejects(demo("T3"), /Unknown demo/);
    await assert.rejects(demo("MX"), /Unknown demo/);
    await assert.rejects(demo("T1", "confirm"), /not permitted/);
    await assert.rejects(demo("M1", "review"), /not permitted/);
    const proposal = { asset: "OSC-04", kind: "Calibration" };
    const draft = await demo("M1", "save_draft", { proposal });
    assert.equal(
      (await q("select count(*) from f3.drafts")).rows[0].count,
      "0",
    );
    await demo("M1", "delete_draft", draft);
    const today = (await demo("M1")).today;
    const initial = {
      ...proposal,
      owner: "T1",
      anchor: today,
      lead: 7,
      months: 6,
    };
    const [first] = await demo("M1", "approve", { rows: [initial] });
    const revision = { ...initial, replaces: first.id, revision: 1, months: 3 };
    await demo("M1", "preview_plan", { rows: [revision] });
    const [second] = await demo("M1", "approve", { rows: [revision] });
    assert.equal(first.id, second.id);
    const getPlan = async (id) =>
      (await demo("M1")).plans.find((p) => p.id === id);
    const edited = await getPlan(first.id);
    assert.equal(edited.months, 3);
    assert.equal(edited.revision, 2);
    assert.equal(
      (await demo("M1")).plans.filter((p) => p.asset === initial.asset).length,
      1,
    );
    await assert.rejects(
      demo("M1", "approve", { rows: [revision] }),
      /Plan changed/,
    );
    const change = async (id, action, who = "M1") =>
      demo(who, action, { id, revision: (await getPlan(id))?.revision });
    await assert.rejects(change(first.id, "purge_plan"), /Only deleted/);
    await assert.rejects(
      change(second.id, "delete_plan", "T1"),
      /not permitted/,
    );
    await assert.rejects(
      change(second.id, "delete_plan", "QM1"),
      /unavailable/,
    );
    await change(first.id, "delete_plan");
    await change(first.id, "restore_plan");
    await change(second.id, "delete_plan");
    await q("select f3_demo.tick()");
    const snapshot = await demo("M1");
    assert(snapshot.plans.find((p) => p.id === second.id).deleted_at);
    assert(
      !snapshot.tasks.some((t) => t.asset === proposal.asset && t.plan_id),
    );
    const [replacement] = await demo("M1", "approve", { rows: [initial] });
    await assert.rejects(change(second.id, "restore_plan"), /Another schedule/);
    await change(replacement.id, "delete_plan");
    await change(second.id, "restore_plan");
    await q("select f3_demo.tick(); select f3_demo.tick()");
    assert.equal(
      (await demo("M1")).tasks.filter((t) => t.plan_id === second.id).length,
      1,
    );
    const conflict = {
      ...revision,
      revision: (await getPlan(second.id)).revision,
    };
    for (const action of ["preview_plan", "approve"]) {
      await assert.rejects(demo("M1", action, { rows: [conflict] }), {
        message: /^A task already exists/,
      });
    }
    await assert.rejects(
      demo("M1", "preview_plan", { rows: [conflict], source: "csv" }),
      { message: /^Row 2/ },
    );
    await change(second.id, "delete_plan");
    assert.equal(
      (await demo("M1")).tasks.filter((t) => t.plan_id === second.id).length,
      1,
    );
    await assert.rejects(
      change(second.id, "purge_plan", "T1"),
      /not permitted/,
    );
    await assert.rejects(change(second.id, "purge_plan", "QM1"), /unavailable/);
    await change(second.id, "purge_plan");
    assert.equal(await getPlan(second.id), undefined);
    assert.equal(
      (await q("select id from f3_demo.service_plans where id=$1", [second.id]))
        .rowCount,
      0,
    );
    assert.equal(
      (await demo("M1")).tasks.filter(
        (t) => t.original_plan_id === second.id && t.plan_id === null,
      ).length,
      1,
    );
    await assert.rejects(change(second.id, "restore_plan"), /unavailable/);
    await assert.rejects(
      demo("M1", "approve", { rows: [initial] }),
      /A task already exists/,
    );
    await change(replacement.id, "purge_plan");
    // Purging an assigned plan must not remove its task or technician's work order.
    await change("P-09", "delete_plan");
    await change("P-09", "purge_plan");
    assert.equal((await demo("T1")).orders[0].id, "WO-000");
    assert.equal(
      (await demo("T1")).tasks.find((t) => t.id === "T-016").original_plan_id,
      "P-09",
    );
    console.log(
      "PASS in-place edits, stale revision, purge permissions and linked orders",
    );
    console.log(
      "PASS same-day revision, CSV errors, delete, restore and task protection",
    );
    console.log("PASS isolated demo logic and private lab separation");
  } finally {
    await demoClient.query("reset role");
    demoClient.release();
  }
  const auth = {};
  for (const id of ["M1", "M2", "T1", "T2", "FX", "MX"]) {
    auth[id] = randomUUID();
    await q("insert into auth.users values($1)", [auth[id]]);
    await q("update f3.staff set uid=$1 where id=$2", [auth[id], id]);
  }
  async function api(id, action = "dashboard", payload = {}) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('request.jwt.claim.sub',$1,true)", [
        auth[id],
      ]);
      await c.query("set local role authenticated");
      const r = await c.query("select public.f3_api($1,$2) as data", [
        action,
        payload,
      ]);
      await c.query("commit");
      return r.rows[0].data;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  }
  const current = await api("M1");
  assert.equal(current.tasks.length, 6);
  assert.equal((await api("MX")).tasks.length, 1);
  assert.equal((await api("T1")).tasks.length, 0);
  await assert.rejects(api("T1", "confirm"), /not permitted/);
  await assert.rejects(api("M1", "review"), /not permitted/);
  console.log("PASS role and lab barriers");
  const plan = {
    asset: "OSC-04",
    kind: "Calibration",
    months: 6,
    lead: 7,
    anchor: current.today,
    owner: "T1",
  };
  await assert.rejects(
    api("M1", "approve", { rows: [plan, { ...plan, anchor: null }] }),
    /Row 3/,
  );
  assert.equal((await api("M1")).plans.length, 2);
  const plans = await api("M1", "approve", { rows: [plan] });
  await q("select f3.tick();select f3.tick()");
  assert.equal(
    (await api("M1")).tasks.filter((x) => x.plan_id === plans[0].id).length,
    1,
  );
  await assert.rejects(api("M1", "approve", { rows: [plan] }), /overlap/);
  const changed = {
    ...plan,
    replaces: plans[0].id,
    revision: 1,
    anchor: new Date(Date.parse(current.today) + 86400000)
      .toISOString()
      .slice(0, 10),
  };
  const concurrent = await Promise.allSettled(
    ["M1", "M2"].map((who) => api(who, "approve", { rows: [changed] })),
  );
  assert.equal(concurrent.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(
    concurrent.find((r) => r.status === "rejected").reason.message,
    /Plan changed/,
  );
  assert.equal(
    (await api("M1")).plans.find((p) => p.id === plans[0].id).revision,
    2,
  );
  assert.equal(
    (await api("M1")).notices.filter(
      (n) => n.task_id === "T-016" && n.kind === "Escalation",
    ).length,
    1,
  );
  console.log(
    "PASS CSV rollback, plan release, revision, notice deduplication",
  );
  const slot = (task) => ({
    task,
    technician: "T1",
    start: changed.anchor + "T09:00+08:00",
    end: changed.anchor + "T10:00+08:00",
    due: changed.anchor + "T12:00+08:00",
  });
  const previews = await Promise.all(
    ["M1", "M2"].map((id, i) =>
      api(id, "preview_booking", slot(i ? "T-018" : "T-014")),
    ),
  );
  await q("update f3.staff set active=false where id='T1'");
  await assert.rejects(api("M1", "confirm", previews[0]), /ineligible/);
  await q("update f3.staff set active=true where id='T1'");
  const r = await Promise.allSettled(
    previews.map((p, i) => api(i ? "M2" : "M1", "confirm", p)),
  );
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  assert.match(
    r.find((x) => x.status === "rejected").reason.message,
    /Slot unavailable/,
  );
  console.log(
    "PASS inactivation after preview and independent connection race",
  );
  const w = (await api("T1")).orders[0];
  const event = {
    event: randomUUID(),
    order: w.id,
    evidence: "example",
    kind: "Failed",
    reason: "Retry",
  };
  await api("FX", "review", event);
  await api("FX", "review", event);
  assert.equal((await api("T1")).events.length, 1);
  assert.equal((await api("T1")).tasks[0].state, "Rework required");
  assert.equal((await api("T2")).orders.length, 1);
  console.log("PASS review replay, role filtering, rework");
}
