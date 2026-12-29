import { useEffect, useRef, useState } from "react";
import { Download, SlidersHorizontal, X } from "lucide-react";
import Papa from "papaparse";

type Row = Record<string, string | number>;
type Item = { id: string | number };
type Options<T extends Item> = {
  name: string;
  all: T[];
  matching: T[];
  page: T[];
  format: (item: T) => Row;
  dateKeys: string[];
  allLabel: string;
};
const dateNames: Record<string, string> = {
  OriginalDueMYT: "Original due",
  WorkingDueMYT: "Working due",
  StartMYT: "Booking start",
  CompletedMYT: "Completed",
  DeadlineMYT: "Deadline",
  TimeMYT: "Activity time",
  NextDue: "Next due",
  Anchor: "First due",
  DeletedMYT: "Deleted",
};
type Scope = "matching" | "selected" | "all";
type Snapshot = {
  name: string;
  dateKeys: string[];
  allLabel: string;
  sets: Record<Scope, Row[]>;
};

function download(name: string, rows: Row[]) {
  if (!rows.length) return;
  const body = Papa.unparse(rows, {
    escapeFormulae: /^(?:[\t\r\n]|\s*[=+@-])/,
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\uFEFF", body], { type: "text/csv;charset=utf-8" }),
  );
  a.download = name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function useCsv<T extends Item>({
  name,
  all,
  matching,
  page,
  format,
  dateKeys,
  allLabel,
}: Options<T>) {
  const [marked, setMarked] = useState<Set<Item["id"]>>(() => new Set());
  const [snapshot, open] = useState<Snapshot>();
  const [error, fail] = useState("");
  const selected = matching.filter((t) => marked.has(t.id));
  // Prune selections when a search or live update removes a row.
  useEffect(() => {
    if (marked.size !== selected.length)
      setMarked(new Set(selected.map((t) => t.id)));
  }, [marked, selected]);
  const check = (item: T) => (
    <input
      type="checkbox"
      className="pick-record"
      aria-label={"Select " + item.id}
      checked={marked.has(item.id)}
      onChange={(e) => {
        const next = new Set(marked);
        if (e.target.checked) next.add(item.id);
        else next.delete(item.id);
        setMarked(next);
      }}
    />
  );
  function customize() {
    fail("");
    const byId = new Map(all.map((t) => [t.id, format(t)]));
    const get = (t: T) => byId.get(t.id)!;
    open({
      name,
      dateKeys,
      allLabel,
      sets: {
        all: [...byId.values()],
        matching: matching.map(get),
        selected: selected.map(get),
      },
    });
  }
  const count = selected.length || matching.length;
  const buttons = (
    <div className="csv-actions">
      <button
        type="button"
        disabled={!count}
        title={"Download " + count + " records with all columns"}
        onClick={() => {
          try {
            fail("");
            download(
              name + (selected.length ? "-selected" : ""),
              (selected.length ? selected : matching).map(format),
            );
          } catch {
            fail("Download failed. Please retry.");
          }
        }}
      >
        <Download />
        {selected.length
          ? "Export selected (" + selected.length + ")"
          : "Export CSV"}
      </button>
      <button
        type="button"
        aria-label="Customize CSV"
        title="Customize CSV"
        disabled={!all.length}
        onClick={customize}
      >
        <SlidersHorizontal />
        <span>Customize</span>
      </button>
      {error && <span role="alert">{error}</span>}
      {snapshot && (
        <ExportDialog data={snapshot} close={() => open(undefined)} />
      )}
    </div>
  );
  const pageChecked = page.length > 0 && page.every((t) => marked.has(t.id));
  const toolbar = matching.length > 0 && (
    <div className="selection-bar">
      <label>
        <input
          type="checkbox"
          className="pick-record"
          aria-label="Select page"
          checked={pageChecked}
          ref={(el) => {
            if (el)
              el.indeterminate =
                !pageChecked && page.some((t) => marked.has(t.id));
          }}
          onChange={(e) => {
            const next = new Set(marked);
            for (const t of page)
              e.target.checked ? next.add(t.id) : next.delete(t.id);
            setMarked(next);
          }}
        />
        This page
      </label>
      {matching.length > page.length && selected.length < matching.length && (
        <button
          type="button"
          className="link"
          onClick={() => setMarked(new Set(matching.map((t) => t.id)))}
        >
          Select all {matching.length}
        </button>
      )}
      {!!selected.length && (
        <>
          <span aria-live="polite">{selected.length} selected</span>
          <button
            type="button"
            className="link"
            onClick={() => setMarked(new Set())}
          >
            Clear selection
          </button>
        </>
      )}
    </div>
  );
  return { buttons, toolbar, check };
}

function ExportDialog({ data, close }: { data: Snapshot; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const { sets, name, dateKeys, allLabel } = data;
  const [dateKey, pickDate] = useState(dateKeys[0]);
  const columns = Object.keys(sets.all[0]);
  const [scope, choose] = useState<Scope>(
    sets.selected.length
      ? "selected"
      : sets.matching.length
        ? "matching"
        : "all",
  );
  const [chosen, set] = useState(columns);
  const [from, since] = useState(""),
    [to, until] = useState(""),
    [error, fail] = useState("");
  const rangeError = !!(from && to && from > to);
  const keys = columns.filter((c) => chosen.includes(c));
  const rows = sets[scope].filter((row) => {
    const date = String(row[dateKey]).slice(0, 10);
    return (
      (!from && !to) || (date && (!from || date >= from) && (!to || date <= to))
    );
  });
  const problem = rangeError
    ? "Choose an end date on or after the start date."
    : !keys.length
      ? "Select at least one column."
      : !rows.length
        ? "No records in this range. Change the dates or scope."
        : "";
  function save() {
    if (problem) return;
    try {
      const records = rows.map((row) =>
        Object.fromEntries(keys.map((k) => [k, row[k]])),
      );
      download(name + "-" + scope, records);
      close();
    } catch {
      fail("Could not prepare this file. Try fewer records or columns.");
    }
  }
  return (
    <dialog
      ref={ref}
      className="csv-dialog"
      aria-labelledby="csv-heading"
      onClose={close}
    >
      <div className="spread">
        <h2 id="csv-heading">Customize CSV</h2>
        <button type="button" aria-label="Close export" onClick={close}>
          <X />
        </button>
      </div>
      <p>Values are fixed when this window opens. Reopen for live changes.</p>
      <div className="csv-range">
        <label>
          Records
          <select
            aria-label="Export scope"
            value={scope}
            onChange={(e) => choose(e.target.value as Scope)}
          >
            <option value="matching" disabled={!sets.matching.length}>
              Filtered ({sets.matching.length})
            </option>
            <option value="selected" disabled={!sets.selected.length}>
              Selected ({sets.selected.length})
            </option>
            <option value="all">
              {allLabel} ({sets.all.length})
            </option>
          </select>
        </label>
        <label>
          Date field · MYT
          <select
            aria-label="Export date field"
            value={dateKey}
            disabled={dateKeys.length === 1}
            onChange={(e) => pickDate(e.target.value)}
          >
            {dateKeys.map((key) => (
              <option key={key} value={key}>
                {dateNames[key]}
              </option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            aria-label="Export from"
            value={from}
            onChange={(e) => since(e.target.value)}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            aria-label="Export through"
            min={from}
            value={to}
            onChange={(e) => until(e.target.value)}
          />
        </label>
      </div>
      <div className="spread">
        <p>Both dates are inclusive. Leave them blank for all dates.</p>
        {(from || to) && (
          <button
            className="link"
            onClick={() => {
              since("");
              until("");
            }}
          >
            Reset dates
          </button>
        )}
      </div>
      <div className="spread">
        <h3>
          Columns · {keys.length} of {columns.length}
        </h3>
        <div className="actions">
          <button className="link" onClick={() => set(columns)}>
            All columns
          </button>
          <button className="link" onClick={() => set([])}>
            Clear columns
          </button>
        </div>
      </div>
      <div className="column-picker">
        {columns.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              className="pick-record"
              checked={chosen.includes(k)}
              onChange={(e) =>
                set(
                  e.target.checked
                    ? [...chosen, k]
                    : chosen.filter((c) => c !== k),
                )
              }
            />
            {k}
          </label>
        ))}
      </div>
      {problem ? (
        <p role="alert">{problem}</p>
      ) : (
        <>
          <h3>
            Preview · {Math.min(3, rows.length)} of {rows.length}
          </h3>
          <div className="csv-preview">
            <div
              style={{
                gridTemplateColumns:
                  "repeat(" + keys.length + ", minmax(148px,1fr))",
              }}
            >
              {keys.map((k) => (
                <b key={k}>{k}</b>
              ))}
              {rows.slice(0, 3).flatMap((r, i) =>
                keys.map((k) => (
                  <span key={i + k} title={String(r[k])}>
                    {r[k]}
                  </span>
                )),
              )}
            </div>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="spread csv-save">
        <span>
          {rows.length} rows · {keys.length} columns · UTF-8
        </span>
        <div className="actions">
          <button onClick={close}>Cancel</button>
          <button className="primary" disabled={!!problem} onClick={save}>
            <Download />
            Download CSV
          </button>
        </div>
      </div>
    </dialog>
  );
}
