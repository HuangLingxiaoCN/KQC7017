import { useCsv } from "./CsvExport";
import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { fmt, message, myDate, rpc, type Page } from "../services/api";
import { matches } from "./Records";
import { PageSize, Pagination, usePagination } from "./Pagination";

type Entry = {
  id: number;
  actor_name: string;
  actor_id: string;
  action: string;
  record_id: string;
  detail: string;
  happened_at: string;
};
const stamp = (at: string) =>
  myDate(at) + " " + fmt(at, false) + ":" + at.slice(17, 19);

export function Activity({ db, go }: Page) {
  const [data, set] = useState<Entry[]>(),
    [error, fail] = useState(""),
    [retry, again] = useState(0);
  const [query, search] = useState(""),
    [actor, who] = useState(""),
    [action, what] = useState(""),
    [from, since] = useState(""),
    [to, until] = useState("");
  useEffect(() => {
    let current = true;
    rpc<Entry[]>("activity").then(
      (rows) => {
        if (current) {
          set(rows);
          fail("");
        }
      },
      (e) => {
        if (current) fail(message(e));
      },
    );
    return () => {
      current = false;
    };
  }, [db, retry]);
  const records = data ?? [];
  const rows = records.filter(
    (e) =>
      (!actor || actor === e.actor_id) &&
      (!action || action === e.action) &&
      (!from || myDate(e.happened_at) >= from) &&
      (!to || myDate(e.happened_at) <= to) &&
      matches(query, [e.actor_name, e.action, e.record_id, e.detail]),
  );
  const actors = new Map(records.map((e) => [e.actor_id, e.actor_name]));
  const actions = [...new Set(records.map((e) => e.action))].sort();
  const paging = usePagination(rows, "activity");
  const csv = useCsv({
    name: "activity-" + db.today,
    all: records,
    matching: rows,
    page: paging.rows,
    format: (e) => ({
      Entry: e.id,
      TimeMYT: stamp(e.happened_at),
      Operator: e.actor_name,
      OperatorID: e.actor_id,
      Action: e.action,
      Record: e.record_id,
      Details: e.detail,
    }),
    dateKeys: ["TimeMYT"],
    allLabel: "All activity",
  });
  function destination(id: string) {
    if (db.plans.some((p) => p.id === id)) return "visits/" + id;
    const task = db.orders.find((o) => o.id === id)?.task_id ?? id;
    if (db.tasks.some((t) => t.id === task)) return "work/" + task;
  }
  return (
    <>
      <div className="title">
        <div>
          <small>{db.lab} · Malaysia time</small>
          <h1>Activity Log</h1>
        </div>
        {csv.buttons}
      </div>
      {error && (
        <div role="alert">
          {error} <button onClick={() => again(retry + 1)}>Retry</button>
        </div>
      )}
      <section className="panel activity-panel">
        <div className="spread">
          <h2>
            <History />
            Lab activity
          </h2>
          <span className="muted">
            {rows.length} of {records.length} entries
          </span>
        </div>
        <div className="log-controls" onChange={() => paging.setPage(1)}>
          <label>
            Search activity
            <input
              type="search"
              value={query}
              placeholder="Record, equipment or name"
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <label>
            Operator
            <select
              aria-label="Operator"
              value={actor}
              onChange={(e) => who(e.target.value)}
            >
              <option value="">All operators</option>
              {[...actors].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Action
            <select
              aria-label="Action"
              value={action}
              onChange={(e) => what(e.target.value)}
            >
              <option value="">All actions</option>
              {actions.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            From
            <input
              type="date"
              value={from}
              onChange={(e) => since(e.target.value)}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              min={from}
              value={to}
              onChange={(e) => until(e.target.value)}
            />
          </label>
          <PageSize paging={paging} />
        </div>
        {(query || actor || action || from || to) && (
          <button
            className="link"
            onClick={() => {
              search("");
              who("");
              what("");
              since("");
              until("");
              paging.setPage(1);
            }}
          >
            Clear filters
          </button>
        )}
        {csv.toolbar}
        {!rows.length && (
          <p className="empty">
            {!data
              ? "Loading activity…"
              : !records.length
                ? "Changes to tasks, plans and work orders will appear here."
                : from && to && from > to
                  ? "Choose an end date on or after the start date."
                  : "No matching activity."}
          </p>
        )}
        {paging.rows.map((e) => {
          const dest = destination(e.record_id);
          return (
            <article key={e.id} className="activity-row">
              <div>
                {csv.check(e)}
                <time dateTime={e.happened_at}>{stamp(e.happened_at)}</time>
                <span className="sub">{e.actor_name}</span>
              </div>
              <div>
                <strong>{e.action}</strong>
                <span className="sub">{e.detail}</span>
              </div>
              {dest ? (
                <button className="link" onClick={() => go(dest)}>
                  {e.record_id}
                </button>
              ) : (
                <span className="code">{e.record_id}</span>
              )}
            </article>
          );
        })}
        <Pagination paging={paging} />
      </section>
    </>
  );
}
