// This suite writes fictional records ONLY to the dedicated QA tenant.
import assert from "node:assert/strict";
import { demo } from "./demo.mjs";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
const trace = [];
const run = Date.now().toString(36);
const ok = (test, detail) => {
  trace.push({ test, detail });
  console.log(test, detail);
};
const [a, b, t, u, fx, other] = await Promise.all(
  ["QM1", "QM2", "QT1", "QT2", "QFX", "M1"].map(demo),
);
const before = await a();
assert.equal(before.lab, "Validation Lab");
const when = (day, h = 0) =>
  new Date(
    Date.parse(before.today) + day * 86400000 + (h - 8) * 3600000,
  ).toISOString();
const plan = {
  asset: "QA-OSC",
  owner: "QT1",
  kind: "Calibration",
  anchor: "2027-02-15",
  months: "6",
};
const trial = await a("save_draft", { proposal: plan });
assert((await a()).drafts.some((d) => d.id === trial.id));
const revisedDraft = await a("save_draft", {
  ...trial,
  proposal: { ...plan, months: "9" },
});
assert.equal(
  (await a()).drafts.find((d) => d.id === trial.id).proposal.months,
  "9",
);
await assert.rejects(b("delete_draft", revisedDraft), /unavailable/);
await a("delete_draft", revisedDraft);
assert(!(await a()).drafts.some((d) => d.id === trial.id));
ok(
  "QA02",
  "Created, read, changed 6 to 9 months, denied another manager, deleted.",
);
const preview = await a("preview_plan", { rows: [plan] });
assert.equal(preview[0].due, "2027-02-15");
await assert.rejects(
  a("approve", { rows: [plan, { ...plan, asset: "QA-DMM", anchor: "" }] }),
  /Row 3/,
);
await assert.rejects(
  a("preview_plan", { rows: [{ ...plan, kind: "Inspection" }] }),
  /Unknown maintenance category/,
);
assert.equal((await a()).plans.length, before.plans.length);
ok(
  "QA04",
  "Invalid third row rolled back the batch. Missing policy blocked. Preview did not write.",
);
const prev = before.plans.find((p) => p.asset === "QA-DMM" && !p.active_to);
const candidate = {
  ...plan,
  asset: "QA-DMM",
  anchor: prev
    ? new Date(Date.parse(prev.anchor) + 86400000).toISOString().slice(0, 10)
    : before.today,
  replaces: prev?.id,
  revision: prev?.revision,
};
const approvals = await Promise.allSettled(
  [a, b].map((c) => c("approve", { rows: [candidate] })),
);
assert.equal(approvals.filter((x) => x.status === "fulfilled").length, 1);
assert.equal(
  (await a()).plans.filter((p) => p.asset === "QA-DMM" && !p.active_to).length,
  1,
);
ok(
  "QA03",
  "Due 15 Feb 2027. Concurrent approvals saved one plan. " +
    approvals.find((x) => x.status === "fulfilled").value[0].id,
);
const requests = new Map(["A", "B", "C"].map((key) => [key, randomUUID()]));
const ticket = (id, asset = "QA-OSC", target = when(2, 17)) =>
  fx("fault", {
    request: requests.get(id),
    asset,
    category: "Signal issue",
    priority: "High",
    target,
  });
const [one, again, two, three] = await Promise.all([
  ticket("A"),
  ticket("A"),
  ticket("B"),
  ticket("C", "QA-DMM", when(-1, 16)),
]);
assert.equal(one.id, again.id);
ok("QA05", "Duplicate fault returned " + one.id + ". Overdue test " + three.id);
const busyDays = new Set(
  before.orders
    .filter((w) => w.technician === "QT1" && !w.ended_at)
    .map((w) =>
      new Date(Date.parse(w.start_at) + 8 * 3600000).toISOString().slice(0, 10),
    ),
);
let slotDay = 20;
while (busyDays.has(when(slotDay, 12).slice(0, 10))) slotDay++;
const proposal = (task, offset = 0) => ({
  task,
  technician: "QT1",
  start: when(slotDay, 9 + offset),
  end: when(slotDay, 10 + offset),
  due: when(slotDay, 12 + offset),
});
const [p1, p2] = await Promise.all([
  a("preview_booking", proposal(one.id)),
  b("preview_booking", proposal(two.id)),
]);
const bookings = await Promise.allSettled([a("confirm", p1), b("confirm", p2)]);
assert.equal(bookings.filter((x) => x.status === "fulfilled").length, 1);
assert.match(
  bookings.find((x) => x.status === "rejected").reason.message,
  /Slot unavailable/,
);
const winner = bookings.findIndex((x) => x.status === "fulfilled");
const task = [one, two][winner].id,
  order = bookings[winner].value.id;
assert.equal((await a()).orders.filter((w) => w.id === order).length, 1);
ok(
  "QA07",
  "Two previews. One order " + order + " for " + task + ", one slot conflict.",
);
assert((await t()).orders.some((w) => w.id === order));
assert(!(await u()).orders.some((w) => w.id === order));
assert(!(await other()).tasks.some((q) => q.id === task));
await assert.rejects(t("preview_booking", proposal(task)), /permitted/);
await assert.rejects(a("review", { order }), /permitted/);
await assert.rejects(
  fx("review", { order: "WO-UNKNOWN", event: randomUUID() }),
  /Unknown/,
);
await assert.rejects(
  a("preview_booking", { ...proposal(three.id), technician: "T3" }),
  /ineligible/,
);
ok(
  "QA12",
  "Another technician and another lab saw no matching order. Manager verdict and technician booking denied.",
);
const event = (kind, orderId = order) => ({
  kind,
  event: randomUUID(),
  order: orderId,
  evidence: "QA-" + run,
  reason: "Cable unstable",
});
const sent = event("Received");
await fx("review", sent);
assert.equal(
  (await t()).tasks.find((x) => x.id === task).state,
  "Pending verification",
);
assert.match((await fx("review", sent)).result, /Duplicate/);
await fx("review", event("Failed"));
await assert.rejects(fx("review", event("Passed")), /Stale/);
const [x, y] = await Promise.all([
  a("preview_booking", proposal(task, 4)),
  b("preview_booking", proposal(task, 5)),
]);
const next = await a("confirm", x);
await assert.rejects(b("confirm", y), /Task changed/);
await assert.rejects(a("confirm", x), /expired/);
ok(
  "QA08",
  "Old version and reused confirmation rejected. Ineligible staff blocked.",
);
await fx("review", event("Passed", next.id));
const after = await a(),
  record = after.tasks.find((q) => q.id === task);
assert.equal(record.state, "Completed");
assert(record.holds.includes("Calibration overdue"));
assert.equal(new Date(record.original_due_at).toISOString(), when(2, 17));
assert.equal(after.orders.filter((w) => w.task_id === task).length, 2);
ok("QA09", task + " completed. Calibration overdue retained.");
ok(
  "QA10",
  order +
    " failed, " +
    next.id +
    " passed. Duplicate ignored, late event rejected, two orders retained.",
);
fs.mkdirSync("test-results", { recursive: true });
fs.writeFileSync(
  "test-results/live.json",
  JSON.stringify(
    {
      run,
      at: new Date(),
      trace,
      overdue: three.id,
      due: candidate.anchor,
      plan: approvals.find((x) => x.status === "fulfilled").value[0].id,
    },
    null,
    2,
  ),
);
