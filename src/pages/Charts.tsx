import { addDays, myDate, type Page, type Task } from "../services/api";
export const statusNames = [
  "Queued",
  "Assigned",
  "Pending verification",
  "Rework required",
  "Completed",
];
const colors = ["#4274bd", "#008679", "#d78c26", "#c05844", "#7861b1"];
function barCount(n: number, label: string) {
  return n + " " + label + (n === 1 ? "" : "s");
}
export function Charts({
  db,
  go,
  work,
  filter,
  due,
}: Page & {
  work: Task[];
  due: (t: Task) => string;
  filter: (label: string) => void;
}) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(db.today, i));
  const bookings = db.orders.filter(
    (o) => !o.ended_at && !o.cancelled && o.start_at,
  );
  const bars = dates.map((date) => {
    const jobs = bookings.filter((o) => myDate(o.start_at!) === date);
    const plans = jobs.filter(
      (o) => db.tasks.find((t) => t.id === o.task_id)?.plan_id,
    ).length;
    return { date, plans, tasks: jobs.length - plans, total: jobs.length };
  });
  const peak = Math.max(1, ...bars.map((b) => b.total));
  const counts = statusNames.map(
    (label) => work.filter((t) => t.state === label).length,
  );
  let offset = 0;
  const segments = counts.map((count, i) => {
    const a = offset;
    offset += (count / Math.max(work.length, 1)) * 100;
    return colors[i] + " " + a + "% " + offset + "%";
  });
  const month = db.today.slice(0, 7);
  const monthly = work.filter((t) => myDate(due(t)).startsWith(month));
  const completed = monthly.filter((t) => t.state === "Completed").length;
  const onHold = db.assets.filter((a) => a.holds.length).length;
  const calibration = db.assets.filter((a) =>
    a.holds.includes("Calibration overdue"),
  ).length;
  return (
    <div className="charts">
      <section className="panel">
        <h2>Work status</h2>
        <p>One-off tasks and plan visits · All dates</p>
        <div className="donut-layout">
          <div
            className="donut"
            style={{
              background: work.length
                ? "conic-gradient(" + segments.join(",") + ")"
                : "#eaf1f2",
            }}
          >
            <div>
              <strong>{work.length}</strong>
              <span>Records</span>
            </div>
          </div>
          <div>
            {statusNames.map((label, i) => (
              <button
                key={label}
                disabled={!counts[i]}
                className="legend-link"
                onClick={() => filter(label)}
              >
                <i style={{ backgroundColor: colors[i] }} />
                {label}
                <b>{counts[i]}</b>
              </button>
            ))}
          </div>
        </div>
        <div className="chart-foot">
          <span>Completed · due this month</span>
          <b>
            {completed} / {monthly.length}
            {monthly.length
              ? " · " + Math.round((completed / monthly.length) * 100) + "%"
              : ""}
          </b>
        </div>
      </section>
      <section className="panel">
        <div className="spread">
          <h2>Bookings · Next 7 days</h2>
          <button className="link" onClick={() => go("schedule")}>
            View schedule →
          </button>
        </div>
        <div className="legend actions">
          <span className="key-task">Task</span>
          <span className="key-plan">Plan</span>
        </div>
        <div className="chart-bars">
          {bars.map(({ date, plans, tasks, total }) => {
            const label =
              date +
              " · " +
              barCount(tasks, "task") +
              " · " +
              barCount(plans, "plan");
            return (
              <button
                key={date}
                aria-label={label}
                title={label}
                onClick={() => go("schedule/" + date + "/day")}
              >
                <b>{total}</b>
                <i style={{ height: (plans * 95) / peak + "px" }} />
                <i style={{ height: (tasks * 95) / peak + "px" }} />
                <span>
                  {new Date(date).toLocaleDateString("en-GB", {
                    weekday: "short",
                    timeZone: "Asia/Kuala_Lumpur",
                  })}
                  <br />
                  {Number(date.slice(-2))}
                </span>
              </button>
            );
          })}
        </div>
        <div className="chart-foot">
          <span>Equipment</span>
          <b>
            {db.assets.length - onHold} clear · {onHold} on hold
          </b>
        </div>
        {calibration > 0 && (
          <span className="sub">{calibration} with overdue calibration</span>
        )}
      </section>
    </div>
  );
}
