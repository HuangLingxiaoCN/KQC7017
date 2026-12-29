import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, CalendarDays, X } from "lucide-react";
import {
  addDays,
  bookingConflict,
  fmt,
  isOneOff,
  localTime,
  myDate,
  reservedSlot,
  type Page,
  type Order,
} from "../services/api";
import { slotHours } from "./WorkTime";
import { Badge } from "./Queue";

export type PickedSlot = {
  day: string;
  person: string;
  start: string;
  end: string;
};
export function readSlot(
  parts: string[],
  db: Page["db"],
): PickedSlot | undefined {
  const [day, person, h] = parts;
  if (
    !validDate(day) ||
    !slotHours.includes(h) ||
    !db.people.some((p) => p.id === person)
  )
    return;
  return {
    day,
    person,
    start: h + ":00",
    end: String(+h + 1).padStart(2, "0") + ":00",
  };
}
function validDate(day: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    addDays(day, 0) === day
  );
}
function minutes(ts: string) {
  const d = new Date(Date.parse(ts) + 28800000);
  return (d.getUTCHours() - 8) * 60 + d.getUTCMinutes();
}
const weekday = (date: string) =>
  new Date(date).toLocaleDateString("en-GB", {
    weekday: "short",
    timeZone: "Asia/Kuala_Lumpur",
  });
type Selection =
  | { kind: "work"; id: string }
  | { kind: "free"; day: string; person: string; hour: string };
export function Schedule({ db, go, params }: Page & { params: string[] }) {
  const day = validDate(params[0]) ? params[0] : db.today;
  const week = params[1] ? params[1] === "week" : innerWidth >= 800;
  const person = db.people.some((p) => p.id === params[2]) ? params[2] : "";
  const people = db.people.filter((p) => !person || p.id === person);
  const [choice, pick] = useState<Selection>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [time, clock] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => clock(Date.now()), 30000);
    return () => clearInterval(tick);
  }, []);
  useEffect(() => {
    if (choice) dialog.current?.showModal();
  }, [choice]);
  const today = myDate(new Date(time).toISOString());
  const now = minutes(new Date(time).toISOString());
  const first = week
    ? addDays(day, -((new Date(day).getUTCDay() + 6) % 7))
    : day;
  const dates = Array.from({ length: week ? 7 : 1 }, (_, i) =>
    addDays(first, i),
  );
  const orders = db.orders.filter(
    (o) =>
      !o.cancelled &&
      !o.ended_at &&
      o.start_at &&
      o.end_at &&
      (!person || o.technician === person) &&
      dates.includes(myDate(o.start_at)),
  );
  const waiting = db.tasks.filter(
    (t) => isOneOff(t) && ["Queued", "Rework required"].includes(t.state),
  );
  function move(date: string, weekly = week, tech = person) {
    if (validDate(date))
      go(["schedule", date, weekly ? "week" : "day", tech].join("/"));
  }
  const selected =
    choice?.kind === "work"
      ? orders.find((o) => o.id === choice.id)
      : undefined;
  const task = db.tasks.find((t) => t.id === selected?.task_id);
  function reservation(o: Order, lane: number, lanes: number) {
    const { start, end } = reservedSlot(o);
    const t = db.tasks.find((t) => t.id === o.task_id);
    const range = fmt(start, false) + "–" + fmt(end, false);
    const duration = (Date.parse(end) - Date.parse(start)) / 60000;
    const pos = minutes(start);
    const label = [
      range,
      o.id,
      t?.plan_id || o.task_id,
      t?.asset_name,
      o.technician_name,
      t?.state,
    ].join(" · ");
    return (
      <button
        key={o.id}
        className={
          "appointment " +
          (t?.plan_id ? "maintenance" : "single") +
          (t?.state === "Pending verification" ? " verifying" : "")
        }
        style={{
          top: pos + "px",
          height: Math.max(1, duration) + "px",
          left: (lane * 100) / lanes + "%",
          width:
            week && lanes === 1 && people.length > 1
              ? "calc(100% - 24px)"
              : 100 / lanes + "%",
        }}
        title={label}
        aria-label={label}
        onClick={() => pick({ kind: "work", id: o.id })}
      >
        <b>{t?.plan_id || o.task_id}</b>
        <span>{range}</span>
        <span>{week ? o.technician_name : t?.asset_name}</span>
      </button>
    );
  }
  function column(date: string, tech?: string) {
    const jobs = orders.filter(
      (o) => myDate(o.start_at!) === date && (!tech || o.technician === tech),
    );
    return (
      <div className="diary-column" key={date + (tech ?? "")}>
        {slotHours.map((hour) => {
          const ts = Date.parse(localTime(date + "T" + hour + ":00"));
          const free = people.filter(
            (p) =>
              (!tech || p.id === tech) &&
              !bookingConflict(db, p.id, ts, ts + 3600000),
          );
          const label =
            date +
            " " +
            hour +
            ":00" +
            (tech ? " · " + db.people.find((p) => p.id === tech)?.name : "");
          return (
            <button
              key={hour}
              type="button"
              className={
                "free-hour" +
                (week && free.length > 0 && free.length < people.length
                  ? " partial"
                  : "")
              }
              disabled={!free.length || ts < time}
              aria-label={"Book " + label}
              title={
                ts < time
                  ? "Past time"
                  : free.length
                    ? "Book " + label
                    : "No full hour available"
              }
              onClick={() =>
                pick({ kind: "free", day: date, person: free[0].id, hour })
              }
            >
              <span>+</span>
            </button>
          );
        })}
        {jobs.map((o) => {
          const lanes = [
            ...new Set(
              jobs
                .filter(
                  (j) =>
                    Date.parse(j.start_at!) < Date.parse(o.end_at!) &&
                    Date.parse(j.end_at!) > Date.parse(o.start_at!),
                )
                .map((j) => j.technician),
            ),
          ].sort();
          return reservation(o, lanes.indexOf(o.technician), lanes.length);
        })}
        {date === today && now >= 0 && now < 720 && (
          <div className="now-marker" style={{ top: now }} />
        )}
      </div>
    );
  }
  const columns = week
    ? dates.map((d) => ({ date: d, person: undefined }))
    : people.map((p) => ({ date: day, person: p }));
  const free = choice?.kind === "free" ? choice : undefined;
  const slot = free
    ? readSlot([free.day, free.person, free.hour], db)
    : undefined;
  const ts = slot ? Date.parse(localTime(slot.day + "T" + slot.start)) : 0;
  const unavailable =
    !!slot &&
    (ts < time || !!bookingConflict(db, slot.person, ts, ts + 3600000));
  const link = free ? "/" + [free.day, free.person, free.hour].join("/") : "";
  return (
    <>
      <div className="title">
        <div>
          <small>{db.lab} · Malaysia time</small>
          <h1>Schedule</h1>
        </div>
        <div className="plan-switch" role="group" aria-label="Calendar view">
          <button aria-pressed={!week} onClick={() => move(day, false)}>
            Day
          </button>
          <button aria-pressed={week} onClick={() => move(day, true)}>
            Week
          </button>
        </div>
      </div>
      <section className="panel calendar">
        <div className="spread calendar-tools">
          <div className="actions">
            <button onClick={() => move(db.today)}>Today</button>
            <button
              aria-label="Previous period"
              onClick={() => move(addDays(day, week ? -7 : -1))}
            >
              <ChevronLeft />
            </button>
            <button
              aria-label="Next period"
              onClick={() => move(addDays(day, week ? 7 : 1))}
            >
              <ChevronRight />
            </button>
            <input
              type="date"
              aria-label="Schedule date"
              value={day}
              onChange={(e) => move(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter technician"
            value={person}
            onChange={(e) => move(day, week, e.target.value)}
          >
            <option value="">All technicians</option>
            {db.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="spread legend">
          <h2>
            <CalendarDays />
            {fmt(first)}
            {week ? " – " + fmt(dates[6]) : ""}
          </h2>
          <div className="actions">
            <span>{orders.length} open</span>
            <span className="key-task">Task</span>
            <span className="key-plan">Plan</span>
            <span className="key-review">Pending verification</span>
          </div>
        </div>
        <div className="diary-scroll">
          <div
            className="diary"
            style={{
              gridTemplateColumns:
                "60px repeat(" +
                Math.max(1, columns.length) +
                ",minmax(122px,1fr))",
            }}
          >
            <div className="diary-head diary-corner">MYT</div>
            {columns.map((c) => (
              <button
                className={"diary-head" + (c.date === today ? " current" : "")}
                key={c.person?.id ?? c.date}
                onClick={() => move(c.date, false, c.person?.id ?? person)}
              >
                {c.person?.name ??
                  weekday(c.date) + " " + Number(c.date.slice(-2))}
              </button>
            ))}
            <div className="diary-time">
              {slotHours.map((h) => (
                <span key={h}>{h}:00</span>
              ))}
              <span>20:00</span>
            </div>
            {columns.map((c) => column(c.date, c.person?.id))}
          </div>
        </div>
        <p className="muted">
          Select a future hour to book a task or plan. Select a reservation for
          details.
        </p>
        {orders.length > 0 && (
          <details className="agenda">
            <summary>View all {orders.length} reservations</summary>
            {orders
              .slice()
              .sort((a, b) => Date.parse(a.start_at!) - Date.parse(b.start_at!))
              .map((o) => (
                <button
                  className="link"
                  key={o.id}
                  onClick={() => pick({ kind: "work", id: o.id })}
                >
                  {fmt(o.start_at!)}–{fmt(o.end_at!, false)} ·{" "}
                  {o.technician_name} · {o.id}
                </button>
              ))}
          </details>
        )}
      </section>
      {choice && (
        <dialog
          className="booking-dialog"
          ref={dialog}
          aria-label="Schedule details"
          onClose={() => pick(undefined)}
        >
          <div className="spread">
            <h2>
              {free ? "Book an hour" : (selected?.id ?? "Booking changed")}
            </h2>
            <button aria-label="Close" onClick={() => dialog.current?.close()}>
              <X />
            </button>
          </div>
          {selected && task ? (
            <>
              <p>
                {task.asset} · {task.asset_name} · {task.kind}
              </p>
              <Badge state={task.state} />
              <p>
                {selected.technician_name} · {fmt(selected.start_at!)}–
                {fmt(selected.end_at!, false)} MYT
              </p>
              <div className="actions">
                {task.plan_id && (
                  <button onClick={() => go("visits/" + task.plan_id)}>
                    View {task.plan_id}
                  </button>
                )}
                <button
                  className="primary"
                  onClick={() => go("work/" + task.id)}
                >
                  Open work order
                </button>
              </div>
            </>
          ) : free && slot ? (
            <>
              <p>
                {fmt(slot.day)} · {slot.start}–{slot.end} MYT
              </p>
              <label>
                Technician
                <select
                  value={free.person}
                  onChange={(e) => pick({ ...free, person: e.target.value })}
                >
                  {people.map((p) => (
                    <option
                      key={p.id}
                      value={p.id}
                      disabled={!!bookingConflict(db, p.id, ts, ts + 3600000)}
                    >
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {unavailable && (
                <p role="alert">
                  This time is no longer available. Choose another slot.
                </p>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!unavailable)
                    go(
                      "assign/" +
                        new FormData(e.currentTarget).get("task") +
                        link,
                    );
                }}
              >
                {waiting.length ? (
                  <label>
                    Unassigned task
                    <select required name="task" defaultValue="">
                      <option value="" disabled>
                        Choose a task
                      </option>
                      {waiting.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.id} · {t.asset_name} · {t.kind}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p>No tasks waiting for assignment.</p>
                )}
                <div className="actions">
                  <button
                    type="button"
                    disabled={unavailable}
                    onClick={() => go("plan" + link)}
                  >
                    New plan
                  </button>
                  {!!waiting.length && (
                    <button className="primary" disabled={unavailable}>
                      Assign task
                    </button>
                  )}
                </div>
              </form>
            </>
          ) : (
            <p>This reservation is no longer active in this view.</p>
          )}
        </dialog>
      )}
    </>
  );
}
