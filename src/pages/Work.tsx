import { useState } from "react";
import { ArrowRight, Clock, ShieldCheck } from "lucide-react";
import {
  rpc,
  fmt,
  localTime,
  addDays,
  message,
  overdue,
  type Task,
  type Page,
} from "../services/api";
import { Badge, Holds, Slots } from "./Queue";
export function Assign({ db, go, task: t }: Page & { task: Task }) {
  const [day, setDay] = useState(addDays(db.today, 1)),
    [person, choose] = useState(db.people[0]?.id || "");
  const [start, from] = useState("09:00"),
    [end, to] = useState("10:00"),
    [due, by] = useState(day + "T12:00");
  const [error, fail] = useState(""),
    [busy, spin] = useState(false),
    [preview, show] = useState<{ token: string; name: string }>();
  async function submit() {
    if (busy) return;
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
          <section className="panel">
            <h2>Booking details</h2>
            <div className="fields">
              <label>
                Technician
                <select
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
                  value={day}
                  onChange={(e) => {
                    setDay(e.target.value);
                    by(e.target.value + "T12:00");
                  }}
                />
              </label>
            </div>
            <p>Available one-hour slots</p>
            <Slots
              db={db}
              day={day}
              person={person}
              onPick={(h) => {
                show(undefined);
                fail("");
                from(h + ":00");
                to(String(+h + 1).padStart(2, "0") + ":00");
                by(day + "T" + Math.max(+h + 2, 12) + ":00");
              }}
            />
            <div className="fields">
              <label>
                Start
                <input
                  type="time"
                  required
                  value={start}
                  onChange={(e) => from(e.target.value)}
                />
              </label>
              <label>
                End
                <input
                  type="time"
                  required
                  value={end}
                  onChange={(e) => to(e.target.value)}
                />
              </label>
            </div>
            <label>
              Working deadline
              <input
                type="datetime-local"
                required
                value={due}
                onChange={(e) => by(e.target.value)}
              />
            </label>
            <p className="muted">
              All times are in Malaysia time (UTC+8). Booking leaves the
              original deadline unchanged.
            </p>
          </section>
          <aside className="panel">
            <h2>{t.asset_name}</h2>
            <p>
              {t.asset} · {t.fault_id || t.plan_id || t.original_plan_id}
            </p>
            <Holds task={t} />
            <dl>
              <dt>Original deadline</dt>
              <dd>{fmt(t.original_due_at)}</dd>
              <dt>Priority</dt>
              <dd>{t.priority}</dd>
              <dt>Task status</dt>
              <dd>
                <Badge state={t.state} />
              </dd>
            </dl>
          </aside>
        </div>
        {error && <p role="alert">{error}</p>}
        {preview && (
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
          <button className="primary" disabled={busy}>
            {preview ? "Confirm assignment" : "Preview booking"}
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
        {manager && ["Queued", "Rework required"].includes(t.state) && (
          <button className="primary" onClick={() => go("assign/" + t.id)}>
            {orders.length ? "Reassign" : "Assign technician"}
            <ArrowRight />
          </button>
        )}
      </div>
      <div className="panel spread">
        <Badge state={t.state} />
        {overdue(db, t) && <strong className="late">Overdue</strong>}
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
                <span>{w.ended_at ? "Closed" : "Active"}</span>
              </div>
              <div className="fields">
                <dl>
                  <dt>Assigned to</dt>
                  <dd>{w.technician_name}</dd>
                  <dt>Booked time</dt>
                  <dd>
                    {fmt(w.start_at)} – {fmt(w.end_at, false)}
                  </dd>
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
                <p>Awaiting evidence from F5.</p>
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
              {t.fault_id || t.plan_id || t.original_plan_id} {t.category}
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
  const [msg, setMsg] = useState(""),
    [busy, spin] = useState(false),
    [err, fail] = useState("");
  async function send(e: React.FormEvent<HTMLFormElement>, action: string) {
    e.preventDefault();
    spin(true);
    setMsg("");
    fail("");
    const d = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const r = await rpc<{ id: string; result: string }>(
        action,
        action === "fault"
          ? { ...d, target: localTime(String(d.target)) }
          : { ...d, event: crypto.randomUUID() },
      );
      setMsg(r.id ? "Ticket received · " + r.id : "F5 · " + r.result);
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
        <form className="panel" onSubmit={(e) => send(e, "fault")}>
          <h2>F2 · Fault ticket</h2>
          <label>
            Fault ID
            <input name="id" required placeholder="F-123" />
          </label>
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
            <input name="category" required maxLength={100} />
          </label>
          <label>
            Priority
            <select name="priority">
              <option>Normal</option>
              <option>High</option>
              <option>Urgent</option>
            </select>
          </label>
          <label>
            Target time (MYT)
            <input
              required
              type="datetime-local"
              name="target"
              defaultValue={addDays(db.today, 1) + "T17:00"}
            />
          </label>
          <button className="primary" disabled={busy}>
            Send ticket
          </button>
        </form>
        <form className="panel" onSubmit={(e) => send(e, "review")}>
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
