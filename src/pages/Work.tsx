import { Deadline, WorkTime } from "./WorkTime";
import { useState, useRef } from "react";
import { ArrowRight, Clock, ShieldCheck } from "lucide-react";
import {
  rpc,
  fmt,
  localTime,
  bookingConflict,
  reservedSlot,
  addDays,
  message,
  overdue,
  type Task,
  type Page,
} from "../services/api";
import { Conflict } from "./Conflict";
import type { PickedSlot } from "./Schedule";
import { Badge, Holds, Slots, TaskActions } from "./Queue";
export function Assign({
  db,
  go,
  task: t,
  slot,
}: Page & { task: Task; slot?: PickedSlot }) {
  const [version] = useState(t.version);
  const changed =
    version !== t.version || !["Queued", "Rework required"].includes(t.state);
  const [day, setDay] = useState(slot?.day ?? addDays(db.today, 1)),
    [person, choose] = useState(
      slot?.person ||
        db.plans.find((p) => p.id === t.plan_id)?.owner_id ||
        db.people[0]?.id ||
        "",
    );
  const [start, from] = useState(slot?.start ?? "09:00"),
    [end, to] = useState(slot?.end ?? "10:00"),
    [due, by] = useState(
      day + "T" + (slot && slot.end > "12:00" ? slot.end : "12:00"),
    );
  const [error, fail] = useState(""),
    [busy, spin] = useState(false),
    [preview, show] = useState<{ token: string; name: string }>();
  const conflict = bookingConflict(
    db,
    person,
    Date.parse(localTime(day + "T" + start)),
    Date.parse(localTime(day + "T" + end)),
  );
  const past = Date.parse(localTime(day + "T" + start)) <= Date.now();
  const invalid =
    !day ||
    !due ||
    due.startsWith("T") ||
    past ||
    start >= end ||
    due < day + "T" + end;
  async function submit() {
    if (busy || conflict || changed || invalid) return;
    spin(true);
    fail("");
    try {
      if (!preview)
        show(
          await rpc<{ token: string; name: string }>("preview_booking", {
            task: t.id,
            technician: person,
            start: localTime(day + "T" + start),
            end: localTime(day + "T" + end),
            due: localTime(due),
          }),
        );
      else {
        const r = await rpc<{ id: string }>("confirm", {
          token: preview.token,
        });
        await go(
          "work/" + t.id,
          "Work order " + r.id + " issued to " + preview.name + ".",
        );
      }
    } catch (e) {
      show(undefined);
      fail(message(e));
    } finally {
      spin(false);
    }
  }
  return (
    <>
      <div className="title">
        <div>
          <small>
            {t.id} · {t.kind}
          </small>
          <h1>Assign technician</h1>
        </div>
      </div>
      <form
        data-editor
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        onChange={() => {
          show(undefined);
          fail("");
        }}
      >
        <div className="split">
          <fieldset disabled={busy || changed} className="panel booking-fields">
            <h2>Booking details</h2>
            <div className="fields">
              <label>
                Technician
                <select
                  name="technician"
                  required
                  value={person}
                  onChange={(e) => choose(e.target.value)}
                >
                  {db.people.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Booking date
                <input
                  type="date"
                  required
                  min={db.today}
                  value={day}
                  onChange={(e) => {
                    setDay(e.target.value);
                    by(e.target.value + "T" + (end > "12:00" ? end : "12:00"));
                  }}
                />
              </label>
            </div>
            <p>Available one-hour slots</p>
            <Slots
              db={db}
              day={day}
              person={person}
              start={start}
              end={end}
              onPick={(h) => {
                show(undefined);
                fail("");
                from(h + ":00");
                to(String(+h + 1).padStart(2, "0") + ":00");
                by(day + "T" + Math.min(20, Math.max(+h + 2, 12)) + ":00");
              }}
            />
            <div className="fields">
              <label>
                Start
                <WorkTime
                  label="Start"
                  value={start}
                  start
                  onChange={(v) => {
                    from(v);
                    if (v >= end) {
                      const next =
                        String(
                          Math.min(Number(v.slice(0, 2)) + 1, 20),
                        ).padStart(2, "0") + ":00";
                      to(next);
                      if (due < day + "T" + next) by(day + "T" + next);
                    }
                  }}
                />
              </label>
              <label>
                End
                <WorkTime
                  label="End"
                  value={end}
                  onChange={(v) => {
                    to(v);
                    if (due < day + "T" + v) by(day + "T" + v);
                  }}
                />
              </label>
            </div>
            <Deadline
              label="Working deadline"
              min={day}
              value={due}
              onChange={by}
            />
            <p className="muted">
              All times are in Malaysia time (UTC+8). Booking leaves the
              original deadline unchanged.
            </p>
          </fieldset>
          <aside className="panel">
            <h2>{t.asset_name}</h2>
            <p>
              {t.asset} ·{" "}
              {t.fault_id || t.plan_id || t.original_plan_id || "Manual"}
            </p>
            <Holds task={t} />
            <dl>
              <dt>Original deadline</dt>
              <dd>{fmt(t.original_due_at)}</dd>
              <dt>Priority</dt>
              <dd>{t.priority}</dd>
              <dt>Task status</dt>
              <dd>
                <Badge
                  state={
                    t.deleted_at && t.state !== "Completed"
                      ? "Cancelled"
                      : t.state
                  }
                  late={overdue(db, t)}
                />
              </dd>
            </dl>
          </aside>
        </div>
        {error && <p role="alert">{error}</p>}
        {changed ? (
          <div role="alert">
            This task has changed since you opened it.{" "}
            <button type="button" onClick={() => go("work/" + t.id)}>
              View latest task
            </button>
          </div>
        ) : invalid ? (
          <p role="alert">
            {past
              ? "Choose a future booking time (MYT)."
              : "Choose a slot that ends after it starts and by the working deadline."}
          </p>
        ) : (
          conflict && (
            <Conflict
              db={db}
              order={conflict}
              preview={!!preview}
              slot={{ day, person, start, end }}
              apply={(next) => {
                setDay(next.day);
                from(next.start);
                to(next.end);
                if (due < next.day + "T" + next.end)
                  by(next.day + "T" + next.end);
                show(undefined);
                fail("");
              }}
            />
          )
        )}
        {preview && !changed && !invalid && !conflict && (
          <section className="panel review">
            <h2>Booking preview</h2>
            <p>
              {preview.name} · {day} · {start} – {end} · Due{" "}
              {due.replace("T", " ")}
            </p>
            <span>Availability is checked again when you confirm.</span>
          </section>
        )}
        <div className="actions bottom">
          <button
            className="primary"
            disabled={busy || !!conflict || changed || invalid}
          >
            {preview && !conflict && !changed && !invalid
              ? "Confirm assignment"
              : "Preview booking"}
            <ArrowRight />
          </button>
        </div>
      </form>
    </>
  );
}
export function Work({ db, go, task: t }: Page & { task: Task }) {
  const manager = db.user.role === "manager",
    orders = db.orders.filter((o) => o.task_id === t.id);
  return (
    <>
      <div className="title">
        <div>
          <small>
            {t.id} · {t.asset} · {t.kind}
          </small>
          <h1>{t.asset_name}</h1>
        </div>
        {manager && !t.plan_id && !t.original_plan_id && (
          <div className="task-actions">
            <TaskActions task={t} go={go} />
            {["Queued", "Rework required"].includes(t.state) && (
              <button className="primary" onClick={() => go("assign/" + t.id)}>
                {orders.length ? "Reassign" : "Assign technician"}
                <ArrowRight />
              </button>
            )}
          </div>
        )}
      </div>
      {t.instructions && (
        <section className="panel" style={{ overflowWrap: "anywhere" }}>
          <h2>Instructions</h2>
          <p>{t.instructions}</p>
        </section>
      )}
      <div className="panel spread">
        <Badge
          state={
            !manager && orders[0]?.cancelled
              ? "Cancelled"
              : !manager &&
                  orders[0]?.ended_at &&
                  db.events.some(
                    (e) => e.order_id === orders[0].id && e.kind === "Failed",
                  )
                ? "Returned"
                : t.deleted_at && t.state !== "Completed"
                  ? "Cancelled"
                  : t.state
          }
          late={(manager || !orders[0]?.ended_at) && overdue(db, t)}
        />
        <Holds task={t} />
      </div>
      <div className="split">
        <div>
          {orders.length === 0 && (
            <section className="panel">No work order issued yet.</section>
          )}
          {orders.map((w) => (
            <section className="panel" key={w.id}>
              <div className="spread">
                <h2>Work order {w.id}</h2>
                <span>
                  {w.cancelled ? "Cancelled" : w.ended_at ? "Closed" : "Active"}
                </span>
              </div>
              <div className="fields">
                <dl>
                  <dt>Assigned to</dt>
                  <dd>{w.technician_name}</dd>
                  {(w.start_at || !w.ended_at) && (
                    <>
                      <dt>Booked time</dt>
                      <dd>
                        {fmt(reservedSlot(w).start)} –{" "}
                        {fmt(reservedSlot(w).end, false)}
                      </dd>
                    </>
                  )}
                </dl>
                <dl>
                  <dt>Working deadline</dt>
                  <dd>{fmt(w.due_at)}</dd>
                  <dt>Original deadline</dt>
                  <dd>{fmt(t.original_due_at)}</dd>
                </dl>
              </div>
              <hr />
              <h3>
                <ShieldCheck /> F5 verification
              </h3>
              {!db.events.some((e) => e.order_id === w.id) && (
                <p>
                  {w.cancelled || t.deleted_at
                    ? "Booking cancelled."
                    : "Awaiting evidence from F5."}
                </p>
              )}
              {db.events
                .filter((e) => e.order_id === w.id)
                .map((e) => (
                  <div className="event" key={e.id}>
                    <b>{e.kind}</b> · {fmt(e.event_at)}
                    <br />
                    {e.evidence_ref} {e.reason && " · " + e.reason}
                  </div>
                ))}
            </section>
          ))}
        </div>
        <aside className="panel">
          <h2>Equipment access</h2>
          <p>{t.holds.length ? "Restricted" : "No active holds"}</p>
          {t.holds.length > 0 && <Holds task={t} />}
          <dl>
            <dt>Source</dt>
            <dd>
              {t.fault_id || t.plan_id || t.original_plan_id || "Manual"}{" "}
              {t.category}
            </dd>
            <dt>Original deadline</dt>
            <dd>{fmt(t.original_due_at)}</dd>
            <dt>Priority</dt>
            <dd>{t.priority}</dd>
          </dl>
          <p className="muted">
            F5 receives repair evidence and returns a read-only verdict. F1
            tracks outstanding restrictions.
          </p>
        </aside>
      </div>
    </>
  );
}
export function Bridge({ db }: Page) {
  const request = useRef("");
  const reviewKey = useRef("");
  const [msg, setMsg] = useState(""),
    [busy, spin] = useState(false),
    [err, fail] = useState("");
  async function send(e: React.FormEvent<HTMLFormElement>, action: string) {
    e.preventDefault();
    if (busy) return;
    spin(true);
    setMsg("");
    fail("");
    const d = Object.fromEntries(new FormData(e.currentTarget));
    if (action === "review" && !reviewKey.current)
      reviewKey.current = crypto.randomUUID();
    if (action === "fault" && !request.current)
      request.current = crypto.randomUUID();
    try {
      const r = await rpc<{
        id: string;
        result: string;
        needs_booking?: string;
      }>(
        action,
        action === "fault"
          ? {
              ...d,
              request: request.current,
              target: localTime(String(d.target)),
            }
          : { ...d, event: reviewKey.current },
      );
      if (r.id) request.current = "";
      else reviewKey.current = "";
      setMsg(
        r.id
          ? "Ticket received · " + r.id
          : "F5 · " +
              r.result +
              (r.needs_booking
                ? " · Slot conflict. Revise " + r.needs_booking + " in Plans."
                : ""),
      );
    } catch (e) {
      fail(message(e));
    } finally {
      spin(false);
    }
  }
  return (
    <>
      <div className="title">
        <div>
          <small>Test integration · {db.lab}</small>
          <h1>External events</h1>
        </div>
      </div>
      <p>
        These F2 and F5 events update the shared demo lab. Use fictional data
        only.
      </p>
      {msg && <p role="status">{msg}</p>}
      {err && <p role="alert">{err}</p>}
      <div className="split equal">
        <form
          className="panel"
          onChange={() => {
            request.current = "";
            setMsg("");
          }}
          onSubmit={(e) => send(e, "fault")}
        >
          <h2>F2 · Fault ticket</h2>
          <p className="muted">
            A task ID is generated automatically. Assign the repair in Tasks.
          </p>
          <label>
            Asset
            <select name="asset">
              {db.assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id} · {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Category
            <select name="category" required defaultValue="">
              <option value="" disabled>
                Choose a fault category
              </option>
              {[
                "Power failure",
                "Mechanical fault",
                "Signal issue",
                "Control logic fault",
                "Communication fault",
                "Other",
              ].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select name="priority">
              <option>Normal</option>
              <option>High</option>
              <option>Urgent</option>
            </select>
          </label>
          <Deadline
            label="Target time (MYT)"
            name="target"
            initial={addDays(db.today, 1) + "T17:00"}
          />
          <button className="primary" disabled={busy}>
            Send ticket
          </button>
        </form>
        <form
          className="panel"
          onChange={() => {
            reviewKey.current = "";
            fail("");
            setMsg("");
          }}
          onSubmit={(e) => send(e, "review")}
        >
          <h2>F5 · Verification</h2>
          <label>
            Active work order
            <select name="order" required defaultValue="">
              <option value="">Select an order</option>
              {db.orders
                .filter((w) => !w.ended_at)
                .map((w) => (
                  <option value={w.id} key={w.id}>
                    {w.id} · {w.task_id} · {w.technician_name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Event
            <select name="kind">
              <option>Received</option>
              <option>Passed</option>
              <option>Failed</option>
            </select>
          </label>
          <label>
            Evidence reference
            <input name="evidence" required maxLength={100} />
          </label>
          <label>
            Reason if failed
            <input name="reason" maxLength={200} />
          </label>
          <p className="muted">
            <Clock /> Events use the server clock.
          </p>
          <button className="primary" disabled={busy}>
            Send event
          </button>
        </form>
      </div>
    </>
  );
}
