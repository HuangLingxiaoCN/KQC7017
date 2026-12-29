import { Fragment, useState, useRef, useEffect } from "react";
import {
  BriefcaseBusiness,
  UserRound,
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  Clock3,
  ShieldAlert,
  Inbox,
  RefreshCw,
  Activity,
  WifiOff,
  Wrench,
  Bell,
  X,
  Radio,
} from "lucide-react";
import {
  fmt,
  reservedSlot,
  type WorkUpdate,
  type Snapshot,
  type Order,
  type Nav,
} from "../services/api";
import { Priority } from "./WorkSort";
import {
  PhoneOverview,
  PhoneFilters,
  groupTitle,
  usePhoneOrders,
} from "./PhoneOrders";
import { Badge } from "./Queue";
import { signOut } from "../services/api";
import { Work } from "./Work";

function readSetting(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function saveSetting(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Notification state stays in memory. */
  }
}
export function Handset({
  db,
  live,
  refresh,
  err,
  path,
  go,
}: {
  path: string;
  go: Nav;
  db: Snapshot;
  live: boolean;
  refresh: () => void;
  err: string;
}) {
  const [tab, choose] = useState("My work"),
    [closed, archive] = useState(false);
  const updates = db.updates ?? [];
  const key = "labwork.updates." + db.user.id;
  const [notice, pop] = useState<WorkUpdate>();
  const seen = useRef(readSetting(key));
  const [read, mark] = useState(() => Number(readSetting(key + ".read") ?? 0));
  const unread = updates.filter((u) => u.id > read).length;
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
    return go("");
  }
  function change(t: string) {
    pop(undefined);
    choose(t);
    go("");
    window.scrollTo(0, 0);
  }
  function inspect(u: WorkUpdate) {
    const current = db.orders.find((o) => o.id === u.order_id);
    if (current) open(current);
    else {
      pop(undefined);
      change("Updates");
    }
  }
  useEffect(() => {
    const latest = updates[0];
    if (!tech || !latest) return;
    const stamp = latest.created_at + "#" + latest.id;
    if (seen.current === stamp) return;
    seen.current = stamp;
    saveSetting(key, stamp);
    pop(latest);
  }, [db, key, tech, updates]);
  useEffect(() => {
    if (tab === "Updates" && !path && updates[0]) {
      mark(updates[0].id);
      saveSetting(key + ".read", String(updates[0].id));
    }
  }, [tab, path, key, updates]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => pop(undefined), 9000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (
      route === "work" &&
      orderKey &&
      !order &&
      updates.some((u) => u.order_id === orderKey)
    ) {
      choose("My work");
      void go("");
    }
  }, [route, orderKey, order, updates, go]);
  const status = err ? "Offline" : live ? "Live" : "Syncing";
  const list = usePhoneOrders(db, closed);
  const { shown, tasks } = list;
  function row(o: Order) {
    const t = tasks.get(o.task_id)!;
    const label = list.status(o);
    const slot = reservedSlot(o);
    const late = list.late(o);
    return (
      <button className="ticket" key={o.id} onClick={() => open(o)}>
        <span className="ticket-top">
          <span className="ticket-ref">
            <span className="code">{o.id}</span>
            {!closed && <Priority value={t.priority} />}
          </span>
          <Badge state={label} late={late} />
        </span>
        <span className="machine">
          <span className="device">
            <Activity />
          </span>
          <span>
            <strong>{t.asset_name}</strong>
            <em>
              {t.asset} · {t.kind} · {t.plan_id || t.original_plan_id || t.id}
            </em>
          </span>
          <ChevronRight />
        </span>
        {(o.start_at || !closed) && (
          <span className="when">
            <CalendarDays />
            {fmt(slot.start)} – {fmt(slot.end, false)}
          </span>
        )}
        {(o.start_at || closed) && (
          <span className="when">
            <Clock3 />
            Due · {fmt(o.due_at)}
          </span>
        )}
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
    ["Updates", Bell],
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
          <button onClick={() => inspect(notice)}>
            <span className="device">
              <Wrench />
            </span>
            <span>
              {notice.title} · {notice.subject}
              <em>
                {notice.asset} · {notice.order_id}
                {unread > 1 ? " · " + unread + " unread" : ""}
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
            Could not refresh. Showing the last available orders.{" "}
            <button onClick={refresh}>Retry</button>
          </p>
        )}
        {path && !order ? (
          <p className="panel">This record is unavailable for your account.</p>
        ) : task && order ? (
          <Work
            db={{
              ...db,
              orders: [order],
            }}
            task={task}
            go={back}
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
                {!closed && <PhoneOverview db={db} list={list} open={open} />}
                <PhoneFilters list={list} closed={closed} />
                {shown.length ? (
                  shown.map((o, i) => (
                    <Fragment key={o.id}>
                      {!closed && groupTitle(list, i, db)}
                      {row(o)}
                    </Fragment>
                  ))
                ) : list.filtered ? (
                  <section className="waiting">
                    <h2>No matching work</h2>
                    <p>Try another keyword or clear your filters.</p>
                    <button onClick={list.reset}>Clear filters</button>
                  </section>
                ) : (
                  <section className="waiting">
                    <span>
                      <Inbox />
                    </span>
                    <h2>{closed ? "No past orders" : "No active work"}</h2>
                    <p>
                      {closed
                        ? "Closed orders will appear here."
                        : "New work will appear here automatically."}
                    </p>
                  </section>
                )}
              </>
            ) : tab === "Updates" ? (
              <section className="panel updates">
                {!updates.length && <p>No work updates yet.</p>}
                {updates.map((u) => {
                  const o = db.orders.find((o) => o.id === u.order_id);
                  return (
                    <button key={u.id} disabled={!o} onClick={() => inspect(u)}>
                      <span>
                        <strong>
                          {u.title} · {u.subject}
                        </strong>
                        <span className="sub">
                          {u.asset} · {u.order_id} · {fmt(u.created_at)}
                        </span>
                      </span>
                      {o && <ChevronRight />}
                    </button>
                  );
                })}
              </section>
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
                <button onClick={signOut}>Sign out</button>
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
            {v === "Updates" && unread > 0 ? " (" + unread + ")" : ""}
          </button>
        ))}
      </nav>
    </>
  );
}
