import { useState } from "react";
import Papa from "papaparse";
import {
  ArrowRight,
  Plus,
  Download,
  Bell,
  CalendarDays,
  ShieldAlert,
} from "lucide-react";
import {
  active,
  overdue,
  fmt,
  myDate,
  addDays,
  type Page,
  type Task,
  type Snapshot,
} from "../services/api";

export function Badge({ state }: { state: string }) {
  const tone =
    state === "Completed"
      ? "ok"
      : state === "Assigned"
        ? "blue"
        : state === "Queued"
          ? "neutral"
          : state === "Pending verification"
            ? "amber"
            : "warn";
  return <span className={"badge " + tone}>{state}</span>;
}
export function Holds({ task }: { task: Task }) {
  return task.holds.length ? (
    <span className="hold">
      <ShieldAlert />
      {task.holds.join(" · ")}
    </span>
  ) : (
    <span className="muted">No restrictions</span>
  );
}
export function Alerts({ db, go }: Page) {
  return (
    <>
      {db.notices.map((n) => (
        <button
          className="alert"
          key={n.id}
          onClick={() => go("work/" + n.task_id)}
        >
          <Bell />
          <b>
            {n.kind} · {n.task_id}
          </b>
          <span>
            {db.tasks.find((t) => t.id === n.task_id)?.asset_name} · Due{" "}
            {fmt(n.due_at)}
          </span>
          <ArrowRight />
        </button>
      ))}
    </>
  );
}
function download(rows: Task[], db: Snapshot) {
  const body = Papa.unparse(
    rows.map((t) => ({
      Task: t.id,
      Asset: t.asset,
      Equipment: t.asset_name,
      Service: t.kind,
      Source: t.plan_id || t.fault_id,
      Priority: t.priority,
      OriginalDueMYT:
        myDate(t.original_due_at) + " " + fmt(t.original_due_at, false),
      State: t.state,
      Overdue: overdue(db, t) ? "Yes" : "No",
      Restrictions: t.holds.join(" / "),
      Technician: active(db, t.id)?.technician_name || "",
    })),
    { escapeFormulae: true },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\uFEFF", body], { type: "text/csv;charset=utf-8" }),
  );
  a.download = "task-queue-" + db.today + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function Slots({
  db,
  day,
  person,
  onPick,
}: {
  db: Snapshot;
  day: string;
  person: string;
  onPick?: (hour: string) => void;
}) {
  const hours = ["08", "09", "10", "11", "13", "14", "15", "16"];
  return (
    <div className="slots">
      {hours.map((h) => {
        const ts = Date.parse(day + "T" + h + ":00:00+08:00");
        const taken = db.orders.some(
          (w) =>
            w.technician === person &&
            !w.ended_at &&
            Date.parse(w.start_at) < ts + 3600000 &&
            Date.parse(w.end_at) > ts,
        );
        return (
          <button
            key={h}
            type="button"
            className={taken ? "taken" : ""}
            title={taken ? "Booked" : "Available for one hour"}
            disabled={taken || !onPick || !day}
            onClick={() => onPick?.(h)}
          >
            {h}:00
          </button>
        );
      })}
    </div>
  );
}
export function Queue({ db, go }: Page) {
  const [status, filter] = useState("All states"),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [day, setDay] = useState(addDays(db.today, 1)),
    [tech, setTech] = useState(db.people[0]?.id || "");
  const rows = db.tasks.filter(
    (t) =>
      (!from || myDate(t.original_due_at) >= from) &&
      (!to || myDate(t.original_due_at) <= to) &&
      (status === "All states" ||
        (status === "Overdue" ? overdue(db, t) : t.state === status)),
  );
  return (
    <>
      <div className="title">
        <div>
          <small>{db.lab} · Malaysia time</small>
          <h1>Task queue</h1>
        </div>
        <div className="actions">
          <button onClick={() => download(rows, db)} disabled={!rows.length}>
            <Download /> Export CSV
          </button>
          <button className="primary" onClick={() => go("plan")}>
            <Plus />
            New plan
          </button>
        </div>
      </div>
      <Alerts db={db} go={go} />
      <section className="panel tablepanel">
        <div className="filters">
          <label>
            Due from
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            Due through
            <input
              type="date"
              min={from}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <label>
            Status
            <select value={status} onChange={(e) => filter(e.target.value)}>
              {[
                "All states",
                "Queued",
                "Assigned",
                "Pending verification",
                "Completed",
                "Rework required",
                "Overdue",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          {(to || from || status !== "All states") && (
            <button
              className="link"
              onClick={() => {
                setFrom("");
                setTo("");
                filter("All states");
              }}
            >
              Clear
            </button>
          )}
          <span className="count">
            {rows.length} {rows.length === 1 ? "task" : "tasks"}
          </span>
        </div>
        <table>
          <thead>
            <tr>
              {[
                "Task",
                "Equipment",
                "Source",
                "Original due",
                "Status",
                "Action",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td>
                  <button
                    className="link code"
                    onClick={() => go("work/" + t.id)}
                  >
                    {t.id}
                  </button>
                </td>
                <td>
                  <strong>{t.asset_name}</strong>{" "}
                  <span className="code">{t.asset}</span>
                  <Holds task={t} />
                </td>
                <td>
                  {t.kind}
                  <span className="sub">
                    {t.fault_id ? "Fault " + t.fault_id : "Plan " + t.plan_id}
                  </span>
                </td>
                <td>
                  {fmt(t.original_due_at)}
                  {overdue(db, t) && <span className="late">Overdue</span>}
                </td>
                <td>
                  <Badge state={t.state} />
                  {active(db, t.id) && (
                    <span className="sub">
                      {active(db, t.id)?.technician_name}
                    </span>
                  )}
                </td>
                <td>
                  {["Queued", "Rework required"].includes(t.state) ? (
                    <button onClick={() => go("assign/" + t.id)}>
                      {t.state === "Queued" ? "Assign" : "Reassign"}
                      <ArrowRight />
                    </button>
                  ) : (
                    <button onClick={() => go("work/" + t.id)}>
                      View
                      <ArrowRight />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="empty">
            {from && to && from > to
              ? "Choose an end date after the start date."
              : "No tasks match. Try a wider date range or another status."}
          </p>
        )}
      </section>
      <section className="panel calendar">
        <h2>
          <CalendarDays /> Availability
        </h2>
        <div className="fields">
          <label>
            Technician
            <select value={tech} onChange={(e) => setTech(e.target.value)}>
              {db.people.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Booking date
            <input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
        </div>
        <p className="muted">One-hour slots · Booked times are crossed out.</p>
        <Slots db={db} day={day} person={tech} />
      </section>
    </>
  );
}
export function MyWork({ db, go }: Page) {
  return (
    <>
      <div className="title">
        <div>
          <small>{db.lab} · Malaysia time</small>
          <h1>My work</h1>
        </div>
      </div>
      <Alerts db={db} go={go} />
      {!db.orders.length && (
        <p className="panel">
          No work orders yet. New assignments will appear here.
        </p>
      )}
      <div className="cards">
        {db.orders.map((w) => {
          const t = db.tasks.find((x) => x.id === w.task_id)!;
          return (
            <section className="panel" key={w.id}>
              <div className="spread">
                <span className="code">{w.id}</span>
                <Badge
                  state={
                    w.ended_at && t.state !== "Completed"
                      ? "Closed"
                      : w.ended_at
                        ? db.events.find((e) => e.order_id === w.id)?.kind ||
                          "Closed"
                        : t.state
                  }
                />
              </div>
              <h2>{t.asset_name}</h2>
              <p>
                {t.asset} · {t.kind}
              </p>
              <p>
                {fmt(w.start_at)} – {fmt(w.end_at, false)}
                <br />
                Working deadline · {fmt(w.due_at)}
              </p>
              <Holds task={t} />
              <button className="primary" onClick={() => go("work/" + t.id)}>
                View work order
                <ArrowRight />
              </button>
            </section>
          );
        })}
      </div>
    </>
  );
}
