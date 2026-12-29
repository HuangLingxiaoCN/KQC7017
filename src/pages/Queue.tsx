import { useCsv } from "./CsvExport";
import { Deadline, slotHours } from "./WorkTime";
import {
  priorities,
  Priority,
  SortBy,
  compareWork,
  type SortMode,
} from "./WorkSort";
import { useRef, useState } from "react";
import { PageSize, Pagination, usePagination } from "./Pagination";
import { SearchBox, matches, taskRow, taskSource } from "./Records";
import { Pencil, Trash2, ArrowRight, Plus, ShieldAlert } from "lucide-react";
import {
  rpc,
  message,
  localTime,
  bookingConflict,
  conflictLabel,
  isOneOff,
  active,
  overdue,
  fmt,
  myDate,
  addDays,
  type Page,
  type Task,
  type Snapshot,
} from "../services/api";

export function Badge({
  state,
  late = false,
}: {
  state: string;
  late?: boolean;
}) {
  if (late) return <span className="badge warn">{state} · Overdue</span>;
  const tone =
    state === "Completed"
      ? "ok"
      : state === "Assigned" || state === "Scheduled"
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
export function Slots({
  db,
  day,
  person,
  onPick,
  excludeTask,
  start,
  end,
}: {
  db: Snapshot;
  day: string;
  person: string;
  excludeTask?: string;
  start: string;
  end: string;
  onPick: (hour: string) => void;
}) {
  const hours = slotHours;
  return (
    <div className="slots">
      {hours.map((h) => {
        const ts = Date.parse(day + "T" + h + ":00:00+08:00");
        const past = ts <= Date.now();
        const taken = bookingConflict(
          db,
          person,
          ts,
          ts + 3600000,
          excludeTask,
        );
        return (
          <button
            key={h}
            type="button"
            className={taken || past ? "taken" : ""}
            aria-pressed={
              !taken &&
              !past &&
              !!day &&
              start === h + ":00" &&
              end === String(+h + 1).padStart(2, "0") + ":00"
            }
            title={
              past
                ? "Past time"
                : taken
                  ? conflictLabel(db, taken) + " · " + taken.id
                  : "Available for one hour"
            }
            disabled={!!taken || !day || past}
            onClick={() => onPick(h)}
          >
            {h}:00
          </button>
        );
      })}
    </div>
  );
}
export function TaskActions({
  task,
  go,
  compact = false,
}: Pick<Page, "go"> & { task: Task; compact?: boolean }) {
  const [busy, spin] = useState(false),
    [error, fail] = useState("");
  if (task.plan_id || task.original_plan_id) return null;
  const locked = ["Completed", "Pending verification"].includes(task.state);
  async function remove() {
    const effect =
      task.state === "Assigned" || task.state === "Pending verification"
        ? " The current booking will be cancelled."
        : "";
    if (
      busy ||
      !confirm(
        "Delete " +
          task.id +
          " (" +
          task.asset +
          ") from Tasks?" +
          effect +
          " Work history will be retained.",
      )
    )
      return;
    spin(true);
    fail("");
    try {
      await rpc("delete_task", { id: task.id, version: task.version });
      await go("", task.id + " deleted.");
    } catch (e) {
      fail(message(e));
    } finally {
      spin(false);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={busy || locked}
        title={locked ? "Read-only after submission" : "Edit task"}
        aria-label={"Edit " + task.id}
        onClick={() => go("task/" + task.id)}
      >
        <Pencil />
        {!compact && "Edit"}
      </button>
      <button
        type="button"
        className="delete-plan"
        disabled={busy}
        title="Delete task"
        aria-label={"Delete " + task.id}
        onClick={remove}
      >
        <Trash2 />
        {!compact && "Delete"}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
export function Queue({ db, go }: Page) {
  const [query, search] = useState("");
  const [priority, setPriority] = useState("");
  const [sort, setSort] = useState<SortMode>("earliest");
  const [status, filter] = useState("All states"),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const all = db.tasks.filter(isOneOff);
  const rows = all.filter(
    (t) =>
      (!query.trim() ||
        matches(query, [
          t.id,
          t.asset,
          t.asset_name,
          t.kind,
          taskSource(t),
          t.instructions,
          t.state,
          t.priority,
          ...t.holds,
          ...db.orders
            .filter((o) => o.task_id === t.id)
            .flatMap((o) => [o.id, o.technician, o.technician_name]),
        ])) &&
      (!priority || t.priority === priority) &&
      (!from || myDate(t.original_due_at) >= from) &&
      (!to || myDate(t.original_due_at) <= to) &&
      (status === "All states" ||
        (status === "Overdue" ? overdue(db, t) : t.state === status)),
  );
  const compare = (a: Task, b: Task) =>
    compareWork(
      sort,
      a.original_due_at,
      b.original_due_at,
      a.priority,
      b.priority,
    ) || a.id.localeCompare(b.id);
  rows.sort(compare);
  all.sort(compare);
  const paging = usePagination(rows, "queue");
  const csv = useCsv({
    name: "tasks-" + db.today,
    all,
    matching: rows,
    page: paging.rows,
    format: (t) => taskRow(db, t),
    dateKeys: ["OriginalDueMYT", "WorkingDueMYT", "StartMYT", "CompletedMYT"],
    allLabel: "All tasks",
  });
  return (
    <>
      <div className="title">
        <div>
          <small>{db.lab} · Malaysia time</small>
          <h1>Tasks</h1>
        </div>
        <div className="actions">
          {csv.buttons}
          <button className="primary" onClick={() => go("task")}>
            <Plus />
            New task
          </button>
        </div>
      </div>
      <section className="panel tablepanel">
        <SearchBox
          name="tasks"
          value={query}
          change={(value) => {
            paging.setPage(1);
            search(value);
          }}
        />
        <div className="filters">
          <label>
            Due from
            <input
              type="date"
              value={from}
              onChange={(e) => {
                paging.setPage(1);
                setFrom(e.target.value);
              }}
            />
          </label>
          <label>
            Due through
            <input
              type="date"
              min={from}
              value={to}
              onChange={(e) => {
                paging.setPage(1);
                setTo(e.target.value);
              }}
            />
          </label>
          <label>
            Status
            <select
              value={status}
              onChange={(e) => {
                paging.setPage(1);
                filter(e.target.value);
              }}
            >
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
          <label>
            Priority
            <select
              value={priority}
              onChange={(e) => {
                paging.setPage(1);
                setPriority(e.target.value);
              }}
            >
              <option value="">All priorities</option>
              {priorities.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <SortBy
            value={sort}
            onChange={(mode) => {
              paging.setPage(1);
              setSort(mode);
            }}
          />
          <PageSize paging={paging} />
          <div className="queue-summary">
            {(query || to || from || priority || status !== "All states") && (
              <button
                className="link"
                onClick={() => {
                  paging.setPage(1);
                  search("");
                  setPriority("");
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
        </div>
        {csv.toolbar}
        <table className="task-table">
          <colgroup>
            <col className="task-number" />
            <col />
            <col className="task-source" />
            <col className="task-due" />
            <col className="task-priority" />
            <col className="task-status" />
            <col className="task-controls" />
          </colgroup>
          <thead>
            <tr>
              {[
                "Task",
                "Equipment",
                "Source",
                "Original due",
                "Priority",
                "Status",
                "Action",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paging.rows.map((t) => (
              <tr key={t.id}>
                <td>
                  {csv.check(t)}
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
                  {t.holds.length ? (
                    t.holds.map((reason) => (
                      <span className="hold" key={reason}>
                        <ShieldAlert />
                        {reason}
                      </span>
                    ))
                  ) : (
                    <span className="muted">No restrictions</span>
                  )}
                </td>
                <td>
                  {t.kind}
                  <span className="sub">{taskSource(t)}</span>
                </td>
                <td>
                  <time dateTime={t.original_due_at}>
                    {fmt(myDate(t.original_due_at))}
                    <span className="sub">
                      {fmt(t.original_due_at, false)}
                      {overdue(db, t) && (
                        <strong className="late-task"> · Overdue</strong>
                      )}
                    </span>
                  </time>
                </td>
                <td>
                  <Priority value={t.priority} />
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
                  <div className="task-actions">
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
                    <TaskActions task={t} go={go} compact />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pagination paging={paging} />
        {!rows.length && (
          <p className="empty">
            {from && to && from > to
              ? "Choose an end date on or after the start date."
              : "No tasks match. Try changing the filters."}
          </p>
        )}
      </section>
    </>
  );
}

export function TaskForm({ db, go, task }: Page & { task?: Task }) {
  const [original] = useState(task);
  const creationKey = useRef("");
  const fixed =
    !!original && (!!original.fault_id || original.state !== "Queued");
  const changed = original?.version !== task?.version;
  const initialDue = original
    ? new Date(Date.parse(original.original_due_at) + 28800000)
        .toISOString()
        .slice(0, 16)
    : addDays(db.today, 1) + "T17:00";
  const [booking] = useState(() =>
    original ? active(db, original.id) : undefined,
  );
  const [busy, spin] = useState(false),
    [error, fail] = useState("");
  if (task && ["Pending verification", "Completed"].includes(task.state))
    return <p className="panel">This task is read-only after submission.</p>;
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || changed) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (!original && !creationKey.current)
      creationKey.current = crypto.randomUUID();
    if (!original) data.request = creationKey.current;
    if (data.due !== initialDue || !original) {
      const value = Date.parse(localTime(String(data.due)));
      if (!Number.isFinite(value) || value <= Date.now())
        return fail("Choose a future deadline in Malaysia time.");
      if (booking?.end_at && value < Date.parse(booking.end_at))
        return fail(
          "The deadline cannot be earlier than the end of the booking.",
        );
    }
    spin(true);
    fail("");
    try {
      const saved = await rpc<{ id: string }>(
        original ? "update_task" : "create_task",
        {
          ...(original && {
            id: original.id,
            version: original.version,
            asset: original.asset,
            kind: original.kind,
          }),
          ...data,
          due:
            original && data.due === initialDue
              ? original.original_due_at
              : localTime(String(data.due)),
        },
      );
      await go(
        "work/" + saved.id,
        original
          ? saved.id + " updated."
          : saved.id + " created. Assign a technician now or later.",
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
          <small>{db.lab} · Malaysia time</small>
          <h1>{original ? "Edit task · " + original.id : "New task"}</h1>
        </div>
      </div>
      <form
        data-editor
        className="panel"
        onSubmit={submit}
        onChange={() => {
          creationKey.current = "";
          fail("");
        }}
      >
        <fieldset disabled={busy} className="editor-fields">
          <h2>Task details</h2>
          <div className="fields">
            <label>
              Asset
              <select
                name="asset"
                required
                defaultValue={original?.asset}
                disabled={fixed}
              >
                {db.assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.id} · {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Service category
              <select
                name="kind"
                defaultValue={original?.kind ?? "Repair"}
                disabled={fixed}
                required
              >
                {db.policies.map((p) => (
                  <option key={p.kind}>{p.kind}</option>
                ))}
              </select>
            </label>
            <Deadline
              label="Due date and time"
              name="due"
              min={original ? undefined : db.today}
              initial={initialDue}
            />
            <label>
              Priority
              <select name="priority" defaultValue={original?.priority}>
                <option>Normal</option>
                <option>High</option>
                <option>Urgent</option>
              </select>
            </label>
            {booking && (
              <label>
                Technician
                <select
                  name="technician"
                  required
                  defaultValue={booking.technician}
                >
                  {db.people.map((p) => {
                    const conflict =
                      p.id !== booking.technician &&
                      booking.start_at &&
                      booking.end_at &&
                      bookingConflict(
                        db,
                        p.id,
                        Date.parse(booking.start_at),
                        Date.parse(booking.end_at),
                      );
                    return (
                      <option key={p.id} value={p.id} disabled={!!conflict}>
                        {p.name}
                        {conflict ? " · Booked" : ""}
                      </option>
                    );
                  })}
                </select>
              </label>
            )}
            {booking?.start_at && booking.end_at && (
              <div className="reservation">
                <strong>Reserved time (MYT)</strong>
                <p>
                  {fmt(booking.start_at)} – {fmt(booking.end_at, false)}
                </p>
                <span className="muted">
                  Reassignment keeps this slot and notifies both technicians.
                </span>
              </div>
            )}
          </div>
          <label>
            Instructions (optional)
            <input
              name="instructions"
              defaultValue={original?.instructions ?? ""}
              maxLength={300}
              placeholder="Describe the work to be done"
            />
          </label>
          <p className="muted">
            {!original
              ? "This task runs once. Assign a technician after saving."
              : fixed
                ? "Equipment and service are fixed for fault tickets and issued work orders."
                : "Changes apply only to this task."}
            {original?.state === "Assigned" &&
              " Changing the due date also updates the technician’s deadline."}
          </p>
        </fieldset>
        {changed && (
          <p role="alert">
            Task changed. Reopen it to edit the latest version.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="actions bottom">
          <button type="button" disabled={busy} onClick={() => go("")}>
            Cancel
          </button>
          <button className="primary" disabled={busy || changed}>
            {original ? "Save changes" : "Create task"}
            <ArrowRight />
          </button>
        </div>
      </form>
    </>
  );
}
