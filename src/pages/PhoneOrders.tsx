import { useState } from "react";
import { Search, SlidersHorizontal, ChevronRight, Clock3 } from "lucide-react";
import {
  fmt,
  myDate,
  reservedSlot,
  type Snapshot,
  type Order,
} from "../services/api";
import { SortBy, compareWork, priorities, type SortMode } from "./WorkSort";
import { matches } from "./Records";

const empty = { query: "", period: "", type: "", priority: "", status: "" };
const dayOf = (o: Order) => myDate(o.start_at ?? o.due_at);
export function usePhoneOrders(db: Snapshot, closed: boolean) {
  const [active, changeActive] = useState(empty),
    [history, changeHistory] = useState(empty);
  const [sort, setSort] = useState<SortMode>("earliest");
  const [expanded, expand] = useState(false);
  const filters = closed ? history : active;
  const set = closed ? changeHistory : changeActive;
  const change = (fields: Partial<typeof empty>) =>
    set((prev) => ({ ...prev, ...fields }));
  const tasks = new Map(db.tasks.map((t) => [t.id, t]));
  const orders = db.orders.filter(
    (o) => !!o.ended_at === closed && tasks.has(o.task_id),
  );
  const now = Date.now();
  const late = (o: Order) => !o.ended_at && Date.parse(o.due_at) < now;
  const today = (o: Order) => dayOf(o) === db.today;
  function status(o: Order) {
    const t = tasks.get(o.task_id)!;
    if (!o.ended_at)
      return t.plan_id && t.state === "Assigned" ? "Scheduled" : t.state;
    const verdict = db.events.find((e) => e.order_id === o.id)?.kind;
    return verdict === "Failed"
      ? "Returned"
      : o.cancelled || (t.deleted_at && verdict !== "Passed")
        ? "Cancelled"
        : "Completed";
  }
  const periods = [
    { name: "Today", test: today },
    { name: "Upcoming", test: (o: Order) => dayOf(o) > db.today },
    { name: "Overdue", test: late },
  ];
  const next = orders
    .filter((o) => !o.ended_at && Date.parse(reservedSlot(o).end) > now)
    .sort(
      (a, b) =>
        Date.parse(reservedSlot(a).start) - Date.parse(reservedSlot(b).start),
    )[0];
  const filtered = Object.values(filters).some(Boolean);
  const period = periods.find((p) => p.name === filters.period);
  const shown = orders
    .filter((o) => {
      const t = tasks.get(o.task_id)!;
      const kind = t.plan_id || t.original_plan_id ? "Plan" : "Task";
      return (
        (!period || period.test(o)) &&
        (!filters.type || kind === filters.type) &&
        (!filters.priority || t.priority === filters.priority) &&
        (!filters.status || status(o) === filters.status) &&
        matches(filters.query, [
          o.id,
          t.id,
          t.plan_id,
          t.original_plan_id,
          t.asset,
          t.asset_name,
          t.kind,
          t.instructions,
          t.category,
          kind,
          status(o),
          t.priority,
          ...t.holds,
          dayOf(o),
        ])
      );
    })
    .sort(
      (a, b) =>
        compareWork(
          closed ? "earliest" : sort,
          closed ? a.due_at : (a.start_at ?? a.due_at),
          closed ? b.due_at : (b.start_at ?? b.due_at),
          tasks.get(a.task_id)!.priority,
          tasks.get(b.task_id)!.priority,
        ) || a.id.localeCompare(b.id),
    );
  return {
    filters,
    change,
    sort,
    setSort,
    expanded,
    expand,
    shown,
    orders,
    tasks,
    next,
    periods,
    late,
    status,
    filtered,
    reset: () => set(empty),
  };
}
type List = ReturnType<typeof usePhoneOrders>;
export function PhoneOverview({
  db,
  list,
  open,
}: {
  db: Snapshot;
  list: List;
  open: (o: Order) => void;
}) {
  const { next, tasks, periods, filters, change, orders } = list;
  const task = next && tasks.get(next.task_id);
  const start = next && reservedSlot(next).start;
  return (
    <section aria-label="Work overview" className="shift">
      <div className="spread">
        <strong>{fmt(db.today)} · MYT</strong>
        <span>{orders.length} open</span>
      </div>
      <div className="shift-counts">
        {periods.map(({ name, test }) => (
          <button
            key={name}
            aria-pressed={filters.period === name}
            onClick={() =>
              change({ period: filters.period === name ? "" : name })
            }
          >
            <strong>{orders.filter(test).length}</strong>
            {name}
          </button>
        ))}
      </div>
      {next && task ? (
        <button className="next-job" onClick={() => open(next)}>
          <Clock3 />
          <span>
            <strong>
              {Date.parse(start) <= Date.now() ? "Now" : "Next"} ·{" "}
              {fmt(start, dayOf(next) !== db.today)}
            </strong>
            <span>
              {task.asset_name} · {task.kind}
            </span>
          </span>
          <ChevronRight />
        </button>
      ) : (
        <div className="no-next">No more bookings scheduled</div>
      )}
    </section>
  );
}
export function PhoneFilters({
  list,
  closed,
}: {
  list: List;
  closed: boolean;
}) {
  const { filters, change, expanded, expand, filtered, reset, shown, orders } =
    list;
  const count = [filters.type, filters.priority, filters.status].filter(
    Boolean,
  ).length;
  return (
    <>
      <div className="phone-search">
        <div className="record-search">
          <Search aria-hidden="true" />
          <input
            aria-label="Search work orders"
            type="search"
            placeholder="ID, equipment or service"
            value={filters.query}
            onChange={(e) => change({ query: e.target.value })}
          />
        </div>
        <button
          aria-label="Filters"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <SlidersHorizontal />
          {count || null}
        </button>
      </div>
      {expanded && (
        <div className="phone-filters">
          <label>
            Source
            <select
              value={filters.type}
              onChange={(e) => change({ type: e.target.value })}
            >
              <option value="">All sources</option>
              <option>Task</option>
              <option>Plan</option>
            </select>
          </label>
          <label>
            Priority
            <select
              value={filters.priority}
              onChange={(e) => change({ priority: e.target.value })}
            >
              <option value="">All priorities</option>
              {priorities.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select
              value={filters.status}
              onChange={(e) => change({ status: e.target.value })}
            >
              <option value="">All states</option>
              {(closed
                ? ["Completed", "Returned", "Cancelled"]
                : ["Scheduled", "Assigned", "Pending verification"]
              ).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="spread phone-results">
        <span aria-live="polite">
          {shown.length} of {orders.length}
        </span>
        {filtered && (
          <button className="link" onClick={reset}>
            Clear
          </button>
        )}
        {!closed && <SortBy value={list.sort} onChange={list.setSort} />}
      </div>
    </>
  );
}
export function groupTitle(list: List, i: number, db: Snapshot) {
  const day = dayOf(list.shown[i]);
  if (list.sort !== "earliest" || (i && day === dayOf(list.shown[i - 1])))
    return null;
  return (
    <h2 className="work-day">
      {day === db.today ? "Today · " : ""}
      {fmt(day)}
    </h2>
  );
}
