import { useState, useRef, useEffect } from "react";
import {
  BriefcaseBusiness,
  Bell,
  UserRound,
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  Clock3,
  ShieldAlert,
  Inbox,
  RefreshCw,
  Activity,
  CheckCircle2,
  WifiOff,
  Wrench,
  X,
  Radio,
} from "lucide-react";
import { fmt, type Snapshot, type Order } from "../services/api";
import { Badge } from "./Queue";
import { changeView, lab, persona } from "../device";
import { Work } from "./Work";

export function Handset({
  db,
  live,
  refresh,
  err,
  path,
  go,
}: {
  path: string;
  go: (dest: string) => void;
  db: Snapshot;
  live: boolean;
  refresh: () => void;
  err: string;
}) {
  const [tab, choose] = useState("My work"),
    [closed, archive] = useState(false);
  const [notice, pop] = useState<Order>(),
    seen = useRef(new Set(db.orders.map((o) => o.id)));
  const [route, taskKey, orderKey] = path.split("/");
  const order =
    route === "work"
      ? db.orders.find(
          (o) => o.task_id === taskKey && (!orderKey || o.id === orderKey),
        )
      : undefined;
  const task = db.tasks.find((t) => t.id === order?.task_id);
  const tech = db.user.role === "technician";

  function open(o: Order) {
    go("work/" + o.task_id + "/" + o.id);
    pop(undefined);
  }
  function back() {
    go("");
  }
  function change(t: string) {
    choose(t);
    go("");
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const fresh = db.orders.find((o) => !o.ended_at && !seen.current.has(o.id));
    db.orders.forEach((o) => seen.current.add(o.id));
    if (fresh && tech) {
      pop(fresh);
      archive(false);
    }
  }, [db, tech]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => pop(undefined), 9000);
    return () => clearTimeout(timer);
  }, [notice]);
  const status = err ? "Offline" : live ? "Live" : "Syncing";
  const shown = db.orders.filter((o) => !!o.ended_at === closed);
  function row(o: Order) {
    const t = db.tasks.find((t) => t.id === o.task_id)!;
    const verdict = db.events.find((e) => e.order_id === o.id)?.kind;
    const label = o.ended_at
      ? verdict === "Failed"
        ? "Returned"
        : "Completed"
      : t.state;
    const late = !o.ended_at && Date.parse(o.due_at) < Date.now();
    return (
      <button className="ticket" key={o.id} onClick={() => open(o)}>
        <span className="ticket-top">
          <span className="code">{o.id}</span>
          <Badge state={label} />
        </span>
        <span className="machine">
          <span className="device">
            <Activity />
          </span>
          <span>
            <strong>{t.asset_name}</strong>
            <em>
              {t.asset} · {t.kind}
            </em>
          </span>
          <ChevronRight />
        </span>
        <span className="when">
          <CalendarDays />
          {fmt(o.start_at)} – {fmt(o.end_at, false)}
        </span>
        <span className={"when " + (late ? "over" : "")}>
          <Clock3 />
          {late ? "Overdue" : "Due"} · {fmt(o.due_at)}
        </span>
        {t.holds.length > 0 && (
          <span className="condition">
            <ShieldAlert />
            {t.holds.join(" · ")}
          </span>
        )}
      </button>
    );
  }
  const sections = [
    ["My work", BriefcaseBusiness],
    ["Alerts", Bell],
    ["Profile", UserRound],
  ] as const;
  return (
    <>
      <header className="apphead">
        <div className="appbar">
          {path ? (
            <button className="mobile-back" onClick={back}>
              <ArrowLeft />
              Back
            </button>
          ) : (
            <div className="brand">
              <img src="./mark.svg" alt="" />
              Labwork
            </div>
          )}
          <button
            className="sync"
            onClick={refresh}
            aria-label="Refresh work orders"
          >
            {err ? <WifiOff /> : <Radio />}
            {status}
          </button>
        </div>
      </header>
      {notice && (
        <div className="incoming" role="status">
          <button onClick={() => open(notice)}>
            <span className="device">
              <Wrench />
            </span>
            <span>
              New work order · {notice.id}
              <em>
                {db.tasks.find((t) => t.id === notice.task_id)?.asset_name} ·{" "}
                {fmt(notice.start_at)}
              </em>
            </span>
          </button>
          <button aria-label="Dismiss" onClick={() => pop(undefined)}>
            <X />
          </button>
        </div>
      )}
      <main className="workspace phonebody">
        {err && (
          <p role="alert">
            Could not refresh. <button onClick={refresh}>Retry</button>
          </p>
        )}
        {path && !order ? (
          <p className="panel">This record is unavailable for your account.</p>
        ) : task && order ? (
          <Work
            db={{
              ...db,
              orders: [order, ...db.orders.filter((o) => o.id !== order.id)],
            }}
            task={task}
            go={() => back()}
          />
        ) : (
          <>
            <small>
              {db.lab} · {db.user.name}
            </small>
            <h1>{tab}</h1>
            {tab === "My work" ? (
              <>
                <div className="segment">
                  {["Active", "History"].map((v, i) => (
                    <button
                      key={v}
                      aria-pressed={closed === !!i}
                      onClick={() => archive(!!i)}
                    >
                      {v} ·{" "}
                      {db.orders.filter((o) => !!o.ended_at === !!i).length}
                    </button>
                  ))}
                </div>
                {shown.length ? (
                  shown.map(row)
                ) : (
                  <section className="waiting">
                    <span>
                      <Inbox />
                    </span>
                    <h2>{closed ? "No past orders" : "No active orders"}</h2>
                    <p>
                      {closed
                        ? "Closed orders will appear here."
                        : "New assignments will appear here automatically."}
                    </p>
                  </section>
                )}
              </>
            ) : tab === "Alerts" ? (
              <>
                {db.notices.length ? (
                  db.notices.map((n) => (
                    <button
                      className="ticket"
                      key={n.id}
                      onClick={() => {
                        const w = db.orders.find(
                          (x) => x.task_id === n.task_id,
                        );
                        if (w) open(w);
                      }}
                    >
                      <span className="when over">
                        <Bell />
                        {n.kind} · {n.task_id}
                      </span>
                      <strong>
                        {db.tasks.find((t) => t.id === n.task_id)?.asset_name}
                      </strong>
                      <span className="when">
                        Due {fmt(n.due_at)}
                        <ChevronRight />
                      </span>
                    </button>
                  ))
                ) : (
                  <section className="waiting">
                    <span>
                      <CheckCircle2 />
                    </span>
                    <h2>All caught up</h2>
                    <p>No reminders right now.</p>
                  </section>
                )}
              </>
            ) : (
              <section className="panel">
                <h2>{db.user.name}</h2>
                <p>Technician · {db.user.id}</p>
                <hr />
                <p>
                  {db.lab}
                  <br />
                  Malaysia time (UTC+8)
                </p>
                <button onClick={refresh}>
                  <RefreshCw />
                  Refresh
                </button>{" "}
                <label>
                  Demo technician
                  <select
                    value={persona.slice(-1)}
                    onChange={(e) => changeView("phone", e.target.value)}
                  >
                    <option value="1">
                      {lab === "QA" ? "QA Technician A" : "A. Lim"}
                    </option>
                    <option value="2">
                      {lab === "QA" ? "QA Technician B" : "S. Raj"}
                    </option>
                  </select>
                </label>
              </section>
            )}
          </>
        )}
      </main>
      <nav className="tabbar">
        {sections.map(([v, I]) => (
          <button key={v} aria-current={tab === v} onClick={() => change(v)}>
            <I />
            {v}
            {v === "Alerts" && !!db.notices.length && (
              <b>{db.notices.length}</b>
            )}
          </button>
        ))}
      </nav>
    </>
  );
}
