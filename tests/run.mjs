// Disposable PostgreSQL. Only the identity provider is stubbed. All F3 SQL is unchanged.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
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
let started = false;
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
    data,
    "--no-sync",
    "--locale=C",
    "--encoding=UTF8",
    "--auth=scram-sha-256",
    "--pwfile=" + file,
    "-U",
    "postgres",
  ]);
  fs.unlinkSync(file);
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
  const q = (...args) => pool.query(...args);
  await q(`create schema auth;create role authenticated;create role anon;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;`);
  for (const f of fs.readdirSync("supabase/migrations").sort()) {
    if (f.includes("_cron")) continue;
    await q(fs.readFileSync("supabase/migrations/" + f, "utf8"));
  }
  await q(fs.readFileSync("supabase/seed.sql", "utf8"));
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
    assert.equal((await demo("M1")).user.role, "manager");
    assert.equal((await demo("T1")).orders[0].id, "WO-000");
    assert.equal((await demo("T2")).orders.length, 0);
    await assert.rejects(demo("T3"), /Unknown demo/);
    await assert.rejects(demo("MX"), /Unknown demo/);
    await assert.rejects(demo("T1", "confirm"), /not permitted/);
    await assert.rejects(demo("M1", "review"), /not permitted/);
    await assert.rejects(
      demoClient.query("select public.f3_api('dashboard')"),
      /permission denied/,
    );
    await assert.rejects(
      demoClient.query("select * from f3_demo.staff"),
      /permission denied/,
    );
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
    const revision = { ...initial, replaces: first.id, months: 3 };
    await demo("M1", "preview_plan", { rows: [revision] });
    const [second] = await demo("M1", "approve", { rows: [revision] });
    const change = (id, action, who = "M1") => demo(who, action, { id });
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
    const conflict = { ...revision, replaces: second.id };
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
    console.log(
      "PASS same-day revision, CSV errors, delete, restore and task protection",
    );
    console.log("PASS anonymous demo and private lab isolation");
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
    anchor: new Date(Date.parse(current.today) + 86400000)
      .toISOString()
      .slice(0, 10),
  };
  await api("M1", "approve", { rows: [changed] });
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
} finally {
  await pool.end();
  if (started) invoke(binary.pg_ctl, ["-D", data, "-m", "fast", "-w", "stop"]);
  if (
    path.dirname(dir) === os.tmpdir() &&
    path.basename(dir).startsWith("kqc7017-pg-")
  )
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}
