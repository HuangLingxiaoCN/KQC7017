// Wait for two separate cron windows with the application closed.
import assert from "node:assert/strict";
import fs from "node:fs";
import { demo } from "./demo.mjs";
const { overdue, plan, due } = JSON.parse(
  fs.readFileSync("test-results/live.json"),
);
const first = demo("QM1"),
  second = demo("QM2"),
  technician = await demo("T1");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function sample() {
  const [x, y, z] = await Promise.all([first(), second(), technician()]);
  return {
    at: new Date().toISOString(),
    generated: x.tasks
      .filter(
        (t) =>
          t.plan_id === plan &&
          new Date(Date.parse(t.original_due_at) + 8 * 3600000)
            .toISOString()
            .slice(0, 10) === due,
      )
      .map((t) => t.id),
    escalations: [x, y].map((s) =>
      s.notices
        .filter((n) => n.task_id === overdue && n.kind === "Escalation")
        .map((n) => n.id),
    ),
    reminder: z.notices
      .filter((n) => n.kind === "Reminder" && n.task_id === "T-016")
      .map((n) => n.id),
  };
}
let initial = await sample();
for (
  let i = 0;
  i < 8 && (!initial.generated.length || !initial.escalations[0].length);
  i++
) {
  await wait(10000);
  initial = await sample();
}
assert.equal(initial.generated.length, 1);
assert.equal(initial.reminder.length, 1);
assert(initial.escalations.every((s) => s.length === 1));
await wait(66000);
const later = await sample();
assert.deepEqual({ ...initial, at: null }, { ...later, at: null });
fs.writeFileSync(
  "test-results/schedule.json",
  JSON.stringify({ plan, overdue, initial, later }, null, 2),
);
console.log(
  "PASS two schedule windows, one release, one reminder and one escalation per manager.",
);
