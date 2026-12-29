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
  const upgrade = process.argv.includes("--upgrade");
  const pending = [];
  for (const f of fs.readdirSync("supabase/migrations").sort()) {
    if (f.includes("_cron")) continue;
    if (upgrade && f.includes("_independent_tasks")) {
      await q(`begin;
        set local search_path=f3_demo,pg_catalog;
        set local timezone='Asia/Kuala_Lumpur';
        update service_plans set deleted_at=now(),active_to=anchor where id='P-18';
        update tasks set original_plan_id=plan_id,plan_id=null where plan_id='P-09';
        delete from service_plans where id='P-09';
        insert into service_plans(id,asset,kind,owner_id,approved_by,anchor,months,lead,next_due)
        values ('P-legacy','DMM-08','Calibration','T2','M1',current_date,6,7,current_date+180);
        insert into tasks(id,asset,kind,plan_id,original_due_at)
        values ('old','DMM-08','Calibration','P-legacy',current_date-1+time '17:00'),
               ('current','DMM-08','Calibration','P-legacy',current_date+time '17:00');
        commit;`);
    }
    const sql = fs.readFileSync("supabase/migrations/" + f, "utf8");
    if (upgrade && f >= "20261229000300")
      pending.push(sql.replace(/^begin;$/m, "").replace(/commit;\s*$/, ""));
    else await q(sql);
  }
  // Exercise the same single transaction used for the hosted upgrade.
  if (upgrade) await q("begin;\n" + pending.join("\n") + "\ncommit;");
  await q(fs.readFileSync("supabase/seed.sql", "utf8"));
  const testMode =
    process.argv.includes("--plans-local") ||
    process.argv.includes("--check-login");
  if (upgrade) {
    const {
      rows: [{ snapshot }],
    } = await q("select public.f3_demo_api('M1','dashboard') as snapshot");
    assert(snapshot.tasks.find((t) => t.id === "T-015").deleted_at);
    assert(snapshot.orders.some((o) => o.id === "WO-000" && !o.ended_at));
    assert.equal(
      snapshot.tasks.find((t) => t.id === "T-016").original_plan_id,
      "P-09",
    );
    assert.deepEqual(
      snapshot.tasks.filter((t) => t.plan_id === "P-legacy").map((t) => t.id),
      ["current"],
    );
    assert(snapshot.orders.some((o) => o.task_id === "current" && !o.ended_at));
    const { rows } = await q(
      "select original_plan_id, deleted_at from f3_demo.tasks where id='old'",
    );
    assert.equal(rows[0].original_plan_id, "P-legacy");
    assert(rows[0].deleted_at);
    console.log(
      "PASS upgrade preserves issued orders and archives superseded queued visits",
    );
  } else if (testMode || process.argv.includes("--local")) {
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
    assert((await demo("T1")).orders.some((o) => o.id === "WO-000"));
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
    const readDraft = async () =>
      (await demo("M1")).drafts.find((d) => d.id === draft.id);
    const initialDraft = await readDraft();
    const oldCopy = { id: draft.id, draft_updated_at: initialDraft.updated_at };
    await demo("M1", "save_draft", {
      ...oldCopy,
      proposal: { ...proposal, months: "9" },
    });
    const newer = await readDraft();
    assert.notEqual(newer.updated_at, initialDraft.updated_at);
    await assert.rejects(
      demo("M1", "save_draft", { ...oldCopy, proposal }),
      /Draft changed/,
    );
    await assert.rejects(demo("M1", "delete_draft", oldCopy), /Draft changed/);
    for (const action of ["preview_plan", "approve"])
      await assert.rejects(
        demo("M1", action, {
          draft: draft.id,
          draft_updated_at: initialDraft.updated_at,
          rows: [proposal],
        }),
        /Draft changed/,
      );
    assert.deepEqual(await readDraft(), newer);
    await demo("M1", "delete_draft", {
      id: draft.id,
      draft_updated_at: newer.updated_at,
    });
    console.log("PASS stale draft save, delete, preview and approval rejected");
    const today = (await demo("M1")).today;
    const tomorrow = new Date(Date.parse(today) + 86400000)
      .toISOString()
      .slice(0, 10);
    const yesterday = new Date(Date.parse(today) - 86400000)
      .toISOString()
      .slice(0, 10);
    const oneOff = {
      asset: "OSC-04",
      kind: "Calibration",
      priority: "High",
      due: today + "T17:00:00+08:00",
    };
    oneOff.due = new Date(Date.parse(oneOff.due) + 60 * 86400000).toISOString();
    await assert.rejects(demo("T1", "create_task", oneOff), /not permitted/);
    await assert.rejects(demo("QM1", "create_task", oneOff), /Unknown asset/);
    await assert.rejects(
      demo("M1", "create_task", { ...oneOff, due: "2000-01-01" }),
      /future deadline/,
    );
    assert.equal(
      (await demo("T1")).orders.filter((o) => !o.ended_at).length,
      2,
    );
    assert.equal((await demo("T2")).orders.length, 0);
    const createOnce = { ...oneOff, request: randomUUID() };
    const manual = await demo("M1", "create_task", createOnce);
    assert.deepEqual(await demo("M1", "create_task", createOnce), manual);
    await assert.rejects(
      demo("M1", "create_task", { ...createOnce, priority: "Urgent" }),
      /already used/,
    );
    await assert.rejects(
      demo("M1", "preview_booking", {
        task: manual.id,
        technician: "T2",
        start: yesterday + "T08:00+08",
        end: yesterday + "T09:00+08",
        due: yesterday + "T10:00+08",
      }),
      /future booking/,
    );
    for (const action of ["preview_plan", "approve"]) {
      for (const [anchor, match] of [
        [yesterday, /Row 2 · Choose a future plan/],
        ["2027-02-30", /Row 2 · Invalid anchor/],
      ]) {
        await assert.rejects(
          demo("M1", action, {
            source: "csv",
            rows: [{ ...proposal, owner: "T1", months: 3, anchor }],
          }),
          match,
        );
      }
    }
    console.log(
      "PASS create retry, past reservations and invalid CSV calendar dates",
    );
    const item = (await demo("M1")).tasks.find((t) => t.id === manual.id);
    assert.equal(item.priority, "High");
    assert.equal(item.plan_id, null);
    assert.equal(item.fault_id, null);
    assert.equal(item.state, "Queued");
    assert(!(await demo("T1")).tasks.some((t) => t.id === manual.id));
    console.log(
      "PASS one-off creation, owner visibility and role/lab isolation",
    );
    {
      const change = {
        ...oneOff,
        id: manual.id,
        version: item.version,
        kind: "Repair",
        asset: "GEN-06",
        instructions: "Check output",
      };
      await assert.rejects(demo("T1", "update_task", change), /not permitted/);
      await assert.rejects(demo("QM1", "delete_task", change), /unavailable/);
      await assert.rejects(
        demo("M1", "delete_task", { id: "T-015", version: 1 }),
        /unavailable/,
      );
      await demo("M1", "update_task", change);
      await assert.rejects(demo("M2", "update_task", change), /changed/);
      await assert.rejects(demo("M2", "delete_task", change), /changed/);
      const revisedJob = (await demo("M1")).tasks.find(
        (t) => t.id === manual.id,
      );
      assert.equal(revisedJob.instructions, "Check output");
      assert(revisedJob.holds.includes("Repair hold"));
      const booking = await demo("M1", "preview_booking", {
        task: manual.id,
        technician: "T2",
        start: tomorrow + "T08:00+08",
        end: tomorrow + "T09:00+08",
        due: tomorrow + "T10:00+08",
      });
      await demo("M2", "delete_task", {
        id: manual.id,
        version: revisedJob.version,
      });
      await assert.rejects(
        demo("M1", "confirm", { token: booking.token }),
        /Task changed/,
      );
      const afterDelete = await demo("M1");
      assert(!afterDelete.tasks.some((t) => t.id === manual.id));
      assert(
        !afterDelete.assets
          .find((a) => a.id === "GEN-06")
          .holds.includes("Repair hold"),
      );
      const fault = afterDelete.tasks.find((t) => t.id === "T-018");
      await demo("M1", "update_task", {
        ...change,
        id: fault.id,
        asset: fault.asset,
        version: fault.version,
        priority: "Urgent",
      });
      assert.equal(
        (await demo("M1")).tasks.find((t) => t.id === fault.id).priority,
        "Urgent",
      );
      console.log(
        "PASS edit, stale writes, role isolation, fault priority, plan protection, release and stale booking",
      );
    }
    const request = randomUUID();
    const report = {
      request,
      category: "Signal issue",
      asset: "OSC-04",
      target: oneOff.due,
      priority: "High",
    };
    const ticket = await demo("FX", "fault", report);
    assert.deepEqual(await demo("FX", "fault", report), ticket);
    const lookup = async (id) =>
      (await demo("M1")).tasks.find((t) => t.id === id);
    const repair = await lookup(ticket.id);
    assert.equal(repair.id, repair.fault_id);
    assert.equal(repair.state, "Queued");
    assert.equal(repair.category, "Signal issue");
    assert(
      (await demo("M1")).tasks.every((t) => !t.fault_id || t.id === t.fault_id),
    );
    await assert.rejects(
      demo("FX", "fault", { ...report, category: "Free text" }),
      /category/,
    );
    const date = oneOff.due.slice(0, 10);
    for (const time of ["07:59", "20:01"]) {
      const due = date + "T" + time + "+08";
      await assert.rejects(
        demo("M1", "create_task", { ...oneOff, due }),
        /08:00/,
      );
      await assert.rejects(
        demo("FX", "fault", { ...report, request: randomUUID(), target: due }),
        /08:00/,
      );
    }
    const slot = {
      task: ticket.id,
      technician: "T1",
      start: date + "T19:00+08",
      end: date + "T20:00+08",
      due: date + "T20:00+08",
    };
    await assert.rejects(
      demo("M1", "preview_booking", { ...slot, start: date + "T07:59+08" }),
      /08:00/,
    );
    const confirmSlot = async (data) =>
      demo("M1", "confirm", await demo("M1", "preview_booking", data));
    const { id: wo } = await confirmSlot(slot);
    const other = await demo("M1", "create_task", oneOff);
    await confirmSlot({ ...slot, task: other.id, technician: "T2" });
    const transfer = {
      ...oneOff,
      kind: "Repair",
      id: ticket.id,
      version: (await lookup(ticket.id)).version,
      technician: "T2",
    };
    await assert.rejects(
      demo("M1", "update_task", transfer),
      /Slot unavailable/,
    );
    assert.equal((await demo("T1")).updates[0].title, "New work order");
    await demo("M1", "delete_task", await lookup(other.id));
    await demo("M1", "update_task", transfer);
    assert.equal((await demo("T1")).updates[0].title, "Task reassigned away");
    assert(!(await demo("T1")).orders.some((o) => o.id === wo));
    assert.equal((await demo("T2")).updates[0].title, "Task reassigned to you");
    assert((await demo("T2")).orders.some((o) => o.id === wo));
    await demo("M1", "delete_task", await lookup(ticket.id));
    assert.equal((await demo("T2")).updates[0].title, "Task deleted");
    assert.equal((await demo("M1")).updates.length, 0);
    console.log(
      "PASS unified fault IDs, retry, categories, MYT boundaries, conflict rollback, transfer and private alerts",
    );
    const initial = {
      ...proposal,
      owner: "T1",
      anchor: tomorrow,
      months: 6,
    };
    const savedPlan = await demo("M1", "save_draft", { proposal: initial });
    const approval = {
      rows: [initial],
      draft: savedPlan.id,
      draft_updated_at: savedPlan.draft_updated_at,
    };
    await demo("M1", "preview_plan", approval);
    const [first] = await demo("M1", "approve", approval);
    assert(!(await demo("M1")).drafts.some((d) => d.id === savedPlan.id));
    await assert.rejects(demo("M1", "approve", approval), /Draft unavailable/);
    console.log("PASS approval consumes the current draft exactly once");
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
      !snapshot.tasks.some(
        (t) => t.asset === proposal.asset && t.plan_id && !t.deleted_at,
      ),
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
      owner: "T3",
    };
    await assert.rejects(
      demo("M1", "preview_plan", { rows: [conflict], source: "csv" }),
      /Row 2/,
    );
    const current = async (person, plan) => {
      const d = await demo(person);
      return d.orders.filter(
        (w) =>
          !w.ended_at &&
          d.tasks.some((t) => t.id === w.task_id && t.plan_id === plan),
      );
    };
    const year = Number(today.slice(0, 4)) + 1;
    const move = {
      ...conflict,
      anchor: year + "-01-31",
      owner: "T2",
      months: 1,
    };
    const plannedSlot = {
      task: "T-014",
      technician: "T2",
      start: move.anchor + "T17:00+08",
      end: move.anchor + "T18:00+08",
      due: move.anchor + "T19:00+08",
    };
    const beforeMove = await demo("M1", "preview_booking", plannedSlot);
    await demo("M2", "approve", { rows: [move] });
    assert.equal((await current("T1", second.id)).length, 0);
    assert.equal((await demo("T1")).updates[0].title, "Plan reassigned away");
    assert.equal((await demo("T2")).updates[0].title, "Plan reassigned to you");
    const [assigned] = await current("T2", second.id);
    assert.equal(
      Date.parse(assigned.start_at),
      Date.parse(move.anchor + "T17:00+08:00"),
    );
    assert.equal(assigned.end_at, assigned.due_at);
    assert.equal(
      Date.parse(assigned.due_at),
      Date.parse(move.anchor + "T18:00+08:00"),
    );
    await assert.rejects(demo("M1", "confirm", beforeMove), /Slot unavailable/);
    await assert.rejects(
      demo("M1", "preview_booking", plannedSlot),
      /Slot unavailable/,
    );
    await assert.rejects(
      demo("M1", "preview_booking", {
        ...plannedSlot,
        start: move.anchor + "T16:30+08",
        end: move.anchor + "T17:01+08",
      }),
      /Slot unavailable/,
    );
    await demo("M1", "preview_booking", {
      ...plannedSlot,
      start: move.anchor + "T16:00+08",
      end: move.anchor + "T17:00+08",
    });
    await demo("M1", "preview_booking", {
      ...plannedSlot,
      start: move.anchor + "T18:00+08",
      end: move.anchor + "T19:00+08",
    });
    const temp = await demo("M1", "create_task", oneOff);
    await confirmSlot({ ...plannedSlot, task: temp.id, technician: "T1" });
    await assert.rejects(
      demo("M1", "update_task", {
        ...oneOff,
        id: temp.id,
        version: (await lookup(temp.id)).version,
        technician: "T2",
      }),
      /Slot unavailable/,
    );
    await demo("M1", "delete_task", await lookup(temp.id));
    const verify = (order, kind, event = randomUUID()) =>
      demo("FX", "review", {
        event,
        order,
        kind,
        evidence: "Check",
        reason: "Retry",
      });
    await verify(assigned.id, "Failed");
    const [retry] = await current("T2", second.id);
    assert.notEqual(retry.id, assigned.id);
    assert.equal(retry.due_at, assigned.due_at);
    const event = randomUUID();
    await verify(retry.id, "Passed", event);
    await verify(retry.id, "Passed", event);
    await demo("M1", "preview_booking", plannedSlot);
    console.log(
      "PASS plan blocks overlapping previews, stale confirmations and transfers, allows adjacent slots, releases on pass",
    );
    const feb = new Date(Date.UTC(year, 2, 0)).toISOString().slice(0, 10);
    assert.equal((await getPlan(second.id)).next_due, feb);
    const [next] = await current("T2", second.id);
    assert.equal(Date.parse(next.due_at), Date.parse(feb + "T18:00+08:00"));
    await verify(next.id, "Passed");
    assert.equal((await getPlan(second.id)).next_due, year + "-03-31");
    assert.equal((await current("T2", second.id)).length, 1);
    console.log(
      "PASS automatic assignment, owner transfer, rework, idempotent review and month-end cycles",
    );
    await change(second.id, "delete_plan");
    assert.equal((await current("T2", second.id)).length, 0);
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
        (t) => t.original_plan_id === second.id && t.state === "Completed",
      ).length,
      2,
    );
    await assert.rejects(change(second.id, "restore_plan"), /unavailable/);
    await change(replacement.id, "purge_plan");
    const cycle = {
      ...initial,
      months: 1,
      anchor: year + "-05-01",
      start: "09:15",
      end: "10:45",
    };
    const overlap = { ...cycle, asset: "DMM-08", start: "10:44", end: "11:00" };
    const submitPlans = (rows, action = "approve") =>
      demo("M1", action, { rows, source: "csv" });
    for (const action of ["preview_plan", "approve"]) {
      await assert.rejects(
        submitPlans([cycle, overlap], action),
        /Row 3 · Slot unavailable/,
      );
      for (const hours of [
        { start: "07:59" },
        { end: "20:01" },
        { start: "10:45" },
        { end: "" },
        { start: "9:15" },
      ]) {
        await assert.rejects(
          submitPlans([{ ...cycle, ...hours }], action),
          /08:00/,
        );
      }
    }
    const [custom] = await submitPlans([cycle]);
    const [work] = await current("T1", custom.id);
    assert.equal(
      Date.parse(work.start_at),
      Date.parse(cycle.anchor + "T09:15+08:00"),
    );
    assert.equal(
      Date.parse(work.due_at),
      Date.parse(cycle.anchor + "T10:45+08:00"),
    );
    await assert.rejects(
      submitPlans([overlap], "preview_plan"),
      /Slot unavailable/,
    );
    await assert.rejects(submitPlans([overlap]), /Slot unavailable/);
    await submitPlans([{ ...overlap, start: "10:45" }], "preview_plan");
    await submitPlans([{ ...overlap, owner: "T2" }], "preview_plan");
    const future = { ...overlap, anchor: year + "-06-01" };
    const [blocker] = await submitPlans([future]);
    const result = await verify(work.id, "Passed");
    assert.equal(result.needs_booking, custom.id);
    const blocked = await getPlan(custom.id);
    assert(blocked.needs_booking);
    assert.equal((await current("T1", custom.id)).length, 0);
    assert.equal((await lookup(work.task_id)).state, "Completed");
    const revised = {
      ...cycle,
      anchor: future.anchor,
      replaces: custom.id,
      revision: blocked.revision,
      start: "11:00",
      end: "12:15",
    };
    await submitPlans([revised]);
    assert.equal((await getPlan(custom.id)).needs_booking, false);
    const [rebooked] = await current("T1", custom.id);
    await verify(rebooked.id, "Passed");
    const [july] = await current("T1", custom.id);
    assert.equal(
      Date.parse(july.start_at),
      Date.parse(year + "-07-01T11:00+08:00"),
    );
    assert.equal(
      Date.parse(july.due_at),
      Date.parse(year + "-07-01T12:15+08:00"),
    );
    const [priorOrder] = await current("T1", blocker.id);
    await change(blocker.id, "delete_plan");
    await assert.rejects(
      demo("M1", "preview_booking", {
        ...plannedSlot,
        task: priorOrder.task_id,
      }),
      /Task changed/,
    );
    const [alternate] = await submitPlans([{ ...future, asset: "SA-03" }]);
    await assert.rejects(
      change(blocker.id, "restore_plan"),
      /Slot unavailable/,
    );
    assert((await getPlan(blocker.id)).deleted_at);
    await change(alternate.id, "delete_plan");
    await change(blocker.id, "restore_plan");
    const one = await demo("M1", "create_task", oneOff);
    await confirmSlot({ ...plannedSlot, task: one.id, technician: "T1" });
    const collided = {
      ...cycle,
      asset: "FG-11",
      anchor: move.anchor,
      start: "17:59",
      end: "19:00",
    };
    await assert.rejects(
      submitPlans([collided], "preview_plan"),
      /Slot unavailable/,
    );
    await assert.rejects(submitPlans([collided]), /Slot unavailable/);
    console.log(
      "PASS custom plan hours, atomic CSV, overlap, adjacency, restore, rebooking and recurrence",
    );
    // Race the same slot through two different workflows and connections.
    const raceDay = year + "-08-15";
    const racing = {
      ...collided,
      anchor: raceDay,
      start: "13:00",
      end: "14:00",
    };
    const before = await demo("M2", "preview_booking", {
      task: "T-014",
      technician: "T1",
      start: raceDay + "T13:59+08:00",
      end: raceDay + "T15:00+08:00",
      due: raceDay + "T16:00+08:00",
    });
    await submitPlans([racing], "preview_plan");
    const outcomes = await Promise.allSettled([
      submitPlans([racing]),
      q("select public.f3_demo_api('M2','confirm',$1)", [before]),
    ]);
    assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
    assert.match(
      outcomes.find((o) => o.status === "rejected").reason.message,
      /Slot unavailable/,
    );
    const afterRace = await demo("M1");
    const winner = afterRace.orders.filter(
      (o) =>
        o.technician === "T1" &&
        !o.ended_at &&
        Date.parse(o.start_at) < Date.parse(raceDay + "T14:00+08:00") &&
        Date.parse(o.end_at) > Date.parse(raceDay + "T13:59+08:00"),
    );
    assert.equal(winner.length, 1);
    assert.equal(
      afterRace.plans.some((p) => p.asset === racing.asset),
      winner[0].task_id !== "T-014",
    );
    console.log(
      "PASS simultaneous plan approval and one-off booking produce one reservation",
    );
    // Rescheduling keeps WO-000. Its old escalations must disappear and
    // the same technician must be eligible for a reminder at the new time.
    const reminders = async (id) =>
      (await demo(id)).notices.filter((n) => n.task_id === "T-016");
    await q("select f3_demo.tick()");
    assert.equal((await reminders("M1")).length, 1);
    assert.equal((await reminders("T1")).length, 1);
    const upcoming = {
      asset: "GEN-06",
      kind: "Calibration",
      owner: "T1",
      anchor: tomorrow,
      start: "08:00",
      end: "09:00",
      months: 3,
      replaces: "P-09",
      revision: (await getPlan("P-09")).revision,
    };
    await demo("M1", "approve", { rows: [upcoming] });
    await q("select f3_demo.tick()");
    assert.deepEqual(
      [(await reminders("M1")).length, (await reminders("T1")).length],
      [0, 1],
      "Remove the obsolete escalation and refresh the reminder",
    );
    const [notice] = await reminders("T1");
    assert.equal(
      Date.parse(notice.due_at),
      Date.parse(tomorrow + "T09:00+08:00"),
    );
    await q("select f3_demo.tick()");
    assert.deepEqual(await reminders("T1"), [notice]);
    const reschedule = async (owner, anchor) => {
      await demo("M1", "approve", {
        rows: [
          {
            ...upcoming,
            anchor,
            owner,
            revision: (await getPlan("P-09")).revision,
          },
        ],
      });
      await q("select f3_demo.tick()");
    };
    await reschedule("T2", tomorrow);
    assert.equal((await reminders("T1")).length, 0);
    assert.equal((await reminders("T2")).length, 1);
    await reschedule("T1", tomorrow);
    assert.equal((await reminders("T1")).length, 1);
    assert.equal((await reminders("T2")).length, 0);
    await reschedule("T1", date);
    assert.equal((await reminders("T1")).length, 0);
    assert.equal((await reminders("M2")).length, 0);
    console.log(
      "PASS rescheduled reminder, cleared escalation and scheduler deduplication",
    );
    // Purging an assigned plan must not remove its task or technician's work order.
    await change("P-09", "delete_plan");
    await change("P-09", "purge_plan");
    assert((await demo("T1")).orders.some((o) => o.id === "WO-000"));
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
