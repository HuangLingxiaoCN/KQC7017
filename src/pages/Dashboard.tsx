import { useCsv } from "./CsvExport";
import { Charts, statusNames } from "./Charts";
import { useRef, useState } from "react";
import {
  CalendarDays,
  ClipboardList,
  Clock3,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";
import {
  active,
  addDays,
  fmt,
  isActivePlan,
  isOneOff,
  myDate,
  overdue,
  planTime,
  type Page,
  type Task,
} from "../services/api";
import { Badge } from "./Queue";
import { taskRow } from "./Records";
import { Pagination, usePagination } from "./Pagination";

export function Dashboard({ db, go }: Page) {
  const [view, select] = useState("Open");
  const plans = db.plans.filter(isActivePlan);
  const pending = plans.filter((p) => p.needs_booking);
  const list = useRef<HTMLElement>(null);
  const work = db.tasks.filter((t) => !t.deleted_at);
  const open = work.filter(
    (t) =>
      !t.completed_at &&
      t.state !== "Completed" &&
      (isOneOff(t) ||
        plans.some((p) => p.id === t.plan_id) ||
        // Earlier versions kept issued orders open after a plan was purged.
        (!!t.original_plan_id && !!active(db, t.id))),
  );
  const due = (t: Task) =>
    active(db, t.id)?.due_at ??
    (t.completed_at
      ? db.orders.find((o) => o.task_id === t.id && !o.cancelled)?.due_at
      : undefined) ??
    t.original_due_at;
  const late = open.filter((t) => overdue(db, t));
  const checking = open.filter((t) => t.state === "Pending verification");
  const oneOff = open.filter(isOneOff);
  const today = open.filter((t) => myDate(due(t)) === db.today);
  const groups: Record<string, Task[]> = {
    Open: open,
    "Open tasks": oneOff,
    ...Object.fromEntries(
      statusNames.map((label) => [
        label,
        work.filter((t) => t.state === label),
      ]),
    ),
    "Due today": today,
    Overdue: late,
    "Pending verification": checking,
    "Next 7 days": open.filter(
      (t) =>
        myDate(due(t)) >= db.today && myDate(due(t)) <= addDays(db.today, 6),
    ),
  };
  const rows = groups[view]
    .slice()
    .sort(
      (a, b) =>
        Date.parse(due(a)) - Date.parse(due(b)) || a.id.localeCompare(b.id),
    );
  const paging = usePagination(rows, "dashboard");
  const csv = useCsv({
    name: "work-" + view.toLowerCase().replaceAll(" ", "-") + "-" + db.today,
    all: work,
    matching: rows,
    page: paging.rows,
    format: (t) => ({
      ...taskRow(db, t),
      DeadlineMYT: myDate(due(t)) + " " + fmt(due(t), false),
    }),
    dateKeys: [
      "DeadlineMYT",
      "OriginalDueMYT",
      "WorkingDueMYT",
      "StartMYT",
      "CompletedMYT",
    ],
    allLabel: "All work",
  });
  function filter(label: string) {
    select(label);
    paging.setPage(1);
    list.current?.scrollIntoView({ block: "start" });
  }
  const metrics = [
    {
      label: "Open tasks",
      count: oneOff.length,
      icon: ClipboardList,
      detail: oneOff.filter((t) => !active(db, t.id)).length + " unassigned",
    },
    {
      label: "Active plans",
      count: plans.length,
      icon: CalendarDays,
      detail: pending.length + " need booking",
    },
    {
      label: "Overdue",
      count: late.length,
      icon: Clock3,
      detail: "Tasks and plan visits",
    },
    {
      label: "Pending verification",
      count: checking.length,
      icon: ShieldCheck,
      detail: "Awaiting F5 review",
    },
  ];
  const loads = db.people.map((p) => ({
    ...p,
    jobs: open.filter((t) => active(db, t.id)?.technician === p.id),
  }));
  const peak = Math.max(1, ...loads.map((p) => p.jobs.length));
  return (
    <>
      <div className="title">
        <div>
          <small>
            {db.lab} · {fmt(db.today)} · MYT
          </small>
          <h1>Dashboard</h1>
        </div>
        {csv.buttons}
      </div>
      <div className="metrics">
        {metrics.map(({ label, count, icon: Icon, detail }) => (
          <button
            className="panel"
            key={label}
            onClick={() =>
              label === "Active plans" ? go("plans") : filter(label)
            }
          >
            <div>
              <Icon />
              {label}
            </div>
            <strong className={label === "Overdue" && count ? "late-task" : ""}>
              {count}
            </strong>
            <span className="muted">{detail}</span>
          </button>
        ))}
      </div>
      {pending.length > 0 && (
        <section className="panel pending-plans">
          <h2>Plans needing a booking</h2>
          <p>
            These visits have no work order because the next slot was taken.
          </p>
          {pending.map((p) => (
            <div key={p.id} className="list">
              <b>
                {p.id} · {p.asset}
              </b>
              <span>
                {p.kind} · {p.next_due} · {planTime(p)} MYT
              </span>
              <button onClick={() => go("revise/" + p.id)}>
                Revise {p.id} <ArrowRight />
              </button>
            </div>
          ))}
        </section>
      )}
      <Charts db={db} go={go} work={work} filter={filter} due={due} />
      <div className="split overview">
        <section className="panel" ref={list}>
          <div className="spread">
            <h2>Work by deadline</h2>
            <select
              aria-label="Show work"
              value={view}
              onChange={(e) => {
                select(e.target.value);
                paging.setPage(1);
              }}
            >
              {Object.entries(groups).map(([label, list]) => (
                <option key={label} value={label}>
                  {label} ({list.length})
                </option>
              ))}
            </select>
          </div>
          <p>One-off tasks and plan visits · Malaysia time</p>
          {csv.toolbar}
          {paging.rows.map((t) => (
            <div className="deadline-row" key={t.id}>
              <div>
                {csv.check(t)}
                <button
                  className="link"
                  onClick={() =>
                    go(
                      t.plan_id && !t.completed_at
                        ? "visits/" + t.plan_id
                        : "work/" + t.id,
                    )
                  }
                >
                  {t.plan_id ?? t.id} · {t.asset_name}
                </button>
                <span className="sub">
                  {t.kind} ·{" "}
                  {active(db, t.id)?.technician_name ??
                    (t.completed_at
                      ? (db.orders.find((o) => o.task_id === t.id)
                          ?.technician_name ?? "Completed")
                      : "Unassigned")}
                </span>
              </div>
              <div>
                <time dateTime={due(t)}>{fmt(due(t))}</time>
                <Badge state={t.state} late={overdue(db, t)} />
              </div>
            </div>
          ))}
          {!rows.length && <p className="empty">No work in this view.</p>}
          <Pagination paging={paging} />
        </section>
        <section className="panel workload">
          <h2>Technician workload</h2>
          <p>Open work orders per technician</p>
          {loads.map((p) => (
            <div className="load-row" key={p.id}>
              <div className="spread">
                <strong>{p.name}</strong>
                <b>{p.jobs.length}</b>
              </div>
              <meter
                aria-label={p.name + " work orders"}
                max={peak}
                value={p.jobs.length}
              />
              <span className="muted">
                {p.jobs.filter((t) => overdue(db, t)).length} overdue ·{" "}
                {p.jobs.filter((t) => today.includes(t)).length} due today
              </span>
            </div>
          ))}
          {!loads.length && <p>No active technicians.</p>}
          <hr />
          <div className="spread">
            <b>Unassigned tasks</b>
            <strong>{oneOff.filter((t) => !active(db, t.id)).length}</strong>
          </div>
        </section>
      </div>
    </>
  );
}
