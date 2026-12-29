import { useCsv } from "./CsvExport";
import { useState } from "react";
import { Badge, Slots } from "./Queue";
import { Conflict } from "./Conflict";
import type { PickedSlot } from "./Schedule";
import { WorkTime } from "./WorkTime";
import { SearchBox, matches, planRow } from "./Records";
import { PageSize, Pagination, usePagination } from "./Pagination";
import Papa from "papaparse";
import { FileUp, Trash2, Plus, Save, ArrowRight } from "lucide-react";
import {
  active,
  bookingConflict,
  localTime,
  planTime,
  isActivePlan,
  overdue,
  addDays,
  message,
  rpc,
  fmt,
  type Page,
  type Proposal,
  type Plan,
} from "../services/api";
type Preview = {
  id: string;
  asset: string;
  type: string;
  kind: string;
  due: string;
  technician: string;
  start: string;
  end: string;
};
export function Plans({ db, go }: Page) {
  const [error, fail] = useState("");
  const [busy, spin] = useState(false);
  const [query, search] = useState("");
  const results = db.plans.filter((p) => {
    if (!query.trim()) return true;
    const tasks = db.tasks.filter((t) => t.plan_id === p.id);
    const ids = new Set(tasks.map((t) => t.id));
    return matches(query, [
      ...Object.values(planRow(db, p)),
      ...ids,
      ...db.orders.filter((o) => ids.has(o.task_id)).map((o) => o.id),
    ]);
  });
  const schedules = results.filter(isActivePlan);
  const deleted = results
    .filter((plan) => plan.deleted_at)
    .sort((a, b) => Date.parse(b.deleted_at!) - Date.parse(a.deleted_at!));
  const [history, showHistory] = useState(false);
  const activePages = usePagination(schedules, "active");
  const historyPages = usePagination(deleted, "history");
  const rows = history ? deleted : schedules;
  const paging = history ? historyPages : activePages;
  const csv = useCsv({
    name: (history ? "plans-history-" : "plans-active-") + db.today,
    all: history
      ? db.plans
          .filter((p) => p.deleted_at)
          .sort((a, b) => Date.parse(b.deleted_at!) - Date.parse(a.deleted_at!))
      : db.plans.filter(isActivePlan),
    matching: rows,
    page: paging.rows,
    format: (p) => planRow(db, p),
    dateKeys: [history ? "DeletedMYT" : "NextDue", "Anchor"],
    allLabel: history ? "All deleted plans" : "All active plans",
  });
  async function changeSchedule(
    plan: Plan,
    action: "restore_plan" | "delete_plan" | "purge_plan",
  ) {
    if (busy) return;
    const { id, asset, revision } = plan;
    const label = `${id} (${asset})`;
    const prompts = {
      delete_plan: `Move ${label} to Plan history? The open work order will be cancelled. Completed work will be kept.`,
      restore_plan: `Restore ${label} to Active plans? The next cycle will be assigned immediately.`,
      purge_plan: `Permanently delete ${label} from the database? This cannot be undone. Existing tasks will keep the original plan number.`,
    };
    if (!confirm(prompts[action])) return;
    spin(true);
    fail("");
    try {
      await rpc(action, { id, revision });
      const messages = {
        delete_plan: " moved to Plan history.",
        restore_plan: " restored.",
        purge_plan: " permanently deleted.",
      };
      await go("plans", id + messages[action]);
    } catch (e) {
      fail(message(e));
    } finally {
      spin(false);
    }
  }
  async function remove(id: string, updatedAt: string) {
    if (busy || !confirm("Permanently delete this draft?")) return;
    spin(true);
    fail("");
    try {
      await rpc("delete_draft", { id, draft_updated_at: updatedAt });
      await go("plans", "Draft deleted.");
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
          <h1>Maintenance plans</h1>
        </div>
        <div className="actions">
          {csv.buttons}
          <button
            className="primary"
            disabled={busy}
            onClick={() => go("plan")}
          >
            <Plus />
            New plan
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {!history && db.drafts.length > 0 && (
        <section className="panel">
          <h2>My drafts</h2>
          {db.drafts.map((d) => (
            <div className="list" key={d.id}>
              <b>
                {d.proposal.asset} · {d.proposal.kind}
              </b>
              <span>Saved {fmt(d.updated_at)}</span>
              <button disabled={busy} onClick={() => go("draft/" + d.id)}>
                Edit draft
              </button>
              <button
                aria-label="Delete draft"
                disabled={busy}
                onClick={() => remove(d.id, d.updated_at)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </section>
      )}
      <section
        className="panel plan-panel"
        aria-label={history ? "Plan history" : "Active plans"}
      >
        <div className="spread">
          <div className="plan-switch" role="group" aria-label="Plan view">
            {["Active", "History"].map((name, i) => (
              <button
                key={name}
                aria-pressed={history === (i === 1)}
                disabled={busy}
                onClick={() => {
                  fail("");
                  showHistory(i === 1);
                }}
              >
                {name}
                <span aria-hidden="true">
                  {i === 1 ? deleted.length : schedules.length}
                </span>
              </button>
            ))}
          </div>
          <SearchBox
            name="plans"
            value={query}
            change={(v) => {
              activePages.setPage(1);
              historyPages.setPage(1);
              search(v);
            }}
          />
          {query && (
            <button
              className="link"
              onClick={() => {
                activePages.setPage(1);
                historyPages.setPage(1);
                search("");
              }}
            >
              Clear
            </button>
          )}
          <PageSize paging={paging} />
        </div>
        {csv.toolbar}
        {!paging.total && (
          <p className="empty">
            {query.trim()
              ? "No plans match. Try another search."
              : history
                ? "No deleted plans."
                : "No active plans."}
          </p>
        )}
        {paging.rows.map((p) => (
          <div className="list" key={p.id}>
            {csv.check(p)}
            <b>
              {p.id} · {p.asset}
              <span className="sub">
                {db.assets.find((a) => a.id === p.asset)?.name}
              </span>
            </b>
            <span>
              {p.kind} · Every {p.months} {p.months === 1 ? "month" : "months"}
              <span className="sub">
                {db.people.find((s) => s.id === p.owner_id)?.name ?? p.owner_id}
              </span>
            </span>
            <span>
              {history
                ? "Deleted " + fmt(p.deleted_at!)
                : "Next due " + p.next_due}
              <span className="sub">{planTime(p)} MYT</span>
              {!history && p.needs_booking && (
                <span className="badge warn">Needs booking</span>
              )}
            </span>
            <button
              aria-label={"Details for " + p.id}
              onClick={() => go("visits/" + p.id)}
            >
              Details
            </button>
            {history ? (
              <>
                <button
                  aria-label={`Restore ${p.id}`}
                  disabled={busy}
                  onClick={() => changeSchedule(p, "restore_plan")}
                >
                  Restore
                </button>
                <button
                  className="delete-plan"
                  aria-label={`Delete ${p.id} permanently`}
                  disabled={busy}
                  onClick={() => changeSchedule(p, "purge_plan")}
                >
                  <Trash2 /> Delete permanently
                </button>
              </>
            ) : (
              <>
                <button disabled={busy} onClick={() => go("revise/" + p.id)}>
                  Revise
                </button>
                <button
                  className="delete-plan"
                  aria-label={`Delete ${p.id}`}
                  disabled={busy}
                  onClick={() => changeSchedule(p, "delete_plan")}
                >
                  <Trash2 /> Delete
                </button>
              </>
            )}
          </div>
        ))}
        <Pagination paging={paging} />
      </section>
    </>
  );
}
export function PlanWork({ db, go, id }: Page & { id: string }) {
  const plan = db.plans.find((p) => p.id === id);
  if (!plan) return <p className="panel">This plan is unavailable.</p>;
  const visits = db.tasks
    .filter((t) => t.plan_id === id)
    .sort(
      (a, b) =>
        Number(!!a.completed_at) - Number(!!b.completed_at) ||
        Date.parse(b.original_due_at) - Date.parse(a.original_due_at),
    );
  return (
    <>
      <div className="title">
        <div>
          <small>
            {plan.id} · {plan.kind} · {plan.asset}
          </small>
          <h1>Plan details</h1>
        </div>
      </div>
      <section className="panel">
        <h2>{db.assets.find((a) => a.id === plan.asset)?.name}</h2>
        <p>
          Technician ·{" "}
          {db.people.find((p) => p.id === plan.owner_id)?.name || plan.owner_id}
        </p>
        <p>
          {plan.deleted_at
            ? "Deleted · No future visits"
            : "Next due " + plan.next_due}
        </p>
        <p>Time · {planTime(plan)} MYT</p>
        {!plan.deleted_at && plan.needs_booking && (
          <p role="alert">
            This cycle has no booking due to a conflict.{" "}
            <button onClick={() => go("revise/" + plan.id)}>Revise plan</button>
          </p>
        )}
        <p>
          Every {plan.months} {plan.months === 1 ? "month" : "months"}
        </p>
        <h2>Execution records</h2>
        {visits.length === 0 && <p className="empty">No work orders yet.</p>}
        {visits.map((t) => (
          <div className="list" key={t.id}>
            <b>{t.id}</b>
            <span>
              Due {fmt(t.original_due_at)}
              {t.completed_at && (
                <span className="sub">Completed {fmt(t.completed_at)}</span>
              )}
            </span>
            <span>
              {active(db, t.id)?.technician_name ??
                db.orders.find((o) => o.task_id === t.id)?.technician_name}
            </span>
            <Badge
              state={t.deleted_at ? "Cancelled" : t.state}
              late={overdue(db, t)}
            />
            <button onClick={() => go("work/" + t.id)}>View</button>
          </div>
        ))}
      </section>
    </>
  );
}
export function PlanForm({
  db,
  go,
  route,
  id,
  onEdit,
  slot,
}: Page & {
  slot?: PickedSlot;
  route: string;
  id: string;
  onEdit: () => void;
}) {
  const draft = db.drafts.find((x) => x.id === id),
    old = db.plans.find((x) => x.id === id && !x.active_to && !x.deleted_at);
  // PlanEditor keeps this version paired with the edited fields across refreshes.
  const [draftStamp] = useState(draft?.updated_at);
  const draftChanged = draftStamp !== draft?.updated_at;
  const [p, set] = useState<Proposal>(
    draft
      ? {
          ...draft.proposal,
          start: draft.proposal.start ?? "17:00",
          end: draft.proposal.end ?? "18:00",
        }
      : {
          asset:
            old?.asset ||
            db.assets.find((x) => x.id === "OSC-04")?.id ||
            db.assets[0]?.id,
          kind: old?.kind || "Calibration",
          owner: slot?.person || old?.owner_id || db.people[0]?.id,
          months: String(old?.months || 6),
          anchor: slot?.day ?? old?.next_due ?? addDays(db.today, 14),
          start: slot?.start ?? old?.start_time.slice(0, 5) ?? "17:00",
          end: slot?.end ?? old?.end_time.slice(0, 5) ?? "18:00",
          replaces: old?.id,
          revision: old?.revision,
        },
  );
  const [batch, load] = useState<Proposal[]>([]),
    [preview, show] = useState<Preview[]>([]),
    [error, fail] = useState(""),
    [busy, spin] = useState(false);
  const policy = db.policies.find((x) => x.kind === p.kind);
  if ((route === "draft" && !draft) || (route === "revise" && !old))
    return <p>Plan unavailable.</p>;
  const excludeTask = db.tasks.find(
    (t) =>
      p.replaces &&
      t.plan_id === p.replaces &&
      !t.completed_at &&
      !t.deleted_at,
  )?.id;
  const stale =
    !!p.replaces &&
    db.plans.find((x) => x.id === p.replaces)?.revision !== p.revision;
  const past =
    !batch.length &&
    !!p.anchor &&
    Date.parse(localTime(p.anchor + "T" + p.start)) <= Date.now();
  const duplicate =
    !batch.length &&
    db.plans.find(
      (x) =>
        isActivePlan(x) &&
        x.id !== p.replaces &&
        x.asset === p.asset &&
        x.kind === p.kind,
    );
  const invalid = !batch.length && (p.start >= p.end || past || !!duplicate);
  const conflict =
    !batch.length &&
    p.start < p.end &&
    !past &&
    p.anchor &&
    bookingConflict(
      db,
      p.owner,
      Date.parse(localTime(p.anchor + "T" + p.start)),
      Date.parse(localTime(p.anchor + "T" + p.end)),
      excludeTask,
    );
  function edit(changes: Partial<Proposal>) {
    onEdit();
    set({ ...p, ...changes });
    show([]);
    fail("");
  }
  const field = (k: keyof Proposal) => ({
    required: true,
    value: p[k] || "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      edit({ [k]: e.target.value });
    },
  });
  async function send(
    action: "save_draft" | "approve" | "preview_plan" | "decline",
  ) {
    if (busy || (draftChanged && action !== "decline")) return;
    if (
      (action === "preview_plan" || action === "approve") &&
      (conflict || invalid || stale)
    )
      return;
    if (action !== "preview_plan") onEdit();
    spin(true);
    fail("");
    try {
      if (action === "decline") {
        await go("plans", "Approval declined. Existing plans unchanged.");
        return;
      }
      if (action === "save_draft") {
        await rpc(action, {
          id: draft?.id,
          draft_updated_at: draftStamp,
          proposal: p,
        });
        await go("plans", "Draft saved.");
        return;
      }
      const result = await rpc<Preview[]>(action, {
        source: batch.length ? "csv" : "form",
        rows: batch.length ? batch : [p],
        draft: draft?.id,
        draft_updated_at: draftStamp,
      });
      if (action === "approve")
        await go(
          "plans",
          (p.replaces ? "Updated " : "Approved ") +
            result
              .map((v) => v.id + " · next due " + v.due + " " + v.end + " MYT")
              .join(", "),
        );
      else show(result);
    } catch (e) {
      fail(message(e));
      show([]);
    } finally {
      spin(false);
    }
  }
  async function upload(file: File) {
    fail("");
    show([]);
    load([]);
    if (file.size > 80000) return fail("Choose a CSV smaller than 80 KB.");
    let text: string;
    spin(true);
    try {
      text = await file.text();
    } catch {
      return fail("Could not read this CSV. Check the file and try again.");
    } finally {
      spin(false);
    }
    const r = Papa.parse<Proposal>(text, {
      header: true,
      skipEmptyLines: true,
      transform: (v) => v.trim(),
    });
    if (r.data.length > 100) return fail("Import up to 100 rows at a time.");
    if (r.errors.length) {
      const first = r.errors[0];
      return fail("CSV row " + ((first.row ?? 0) + 2) + " · " + first.message);
    }
    if (
      !r.data.length ||
      ![
        "asset,kind,anchor,months,owner",
        "asset,kind,anchor,months,owner,start,end",
      ].includes(r.meta.fields?.join(",") ?? "")
    )
      return fail(
        "Use the sample CSV headers. The start and end columns are optional as a pair.",
      );
    load(
      r.data.map((row) => ({
        ...row,
        start: row.start ?? "17:00",
        end: row.end ?? "18:00",
      })),
    );
  }
  return (
    <>
      <div className="title">
        <div>
          <small>
            {p.replaces ? "Revision of " + p.replaces : "Service scheduling"}
          </small>
          <h1>Maintenance plan</h1>
        </div>
      </div>
      <form
        data-editor
        onSubmit={(e) => {
          e.preventDefault();
          send("preview_plan");
        }}
      >
        <fieldset disabled={busy} className="split plan-fields">
          <section className="panel">
            <div className="spread">
              <h2>Plan details</h2>
              {!draft && !old && (
                <label className="file">
                  <FileUp />
                  Import CSV
                  <input
                    type="file"
                    accept=".csv"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) upload(f);
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>
            {batch.length ? (
              <>
                <p>
                  {batch.length} rows imported for review. No changes saved.
                </p>
                {batch.map((b, i) => (
                  <p key={i}>
                    Row {i + 2} · {b.asset} · {b.kind} · {b.anchor} · {b.start}–
                    {b.end} MYT · {b.months} mo · {b.owner}
                  </p>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    load([]);
                    show([]);
                    fail("");
                  }}
                >
                  Clear import
                </button>
              </>
            ) : (
              <>
                <div className="fields">
                  <label>
                    Asset
                    <select {...field("asset")}>
                      {db.assets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.id} · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Service category
                    <select {...field("kind")}>
                      {db.policies
                        .filter((x) => x.kind !== "Repair")
                        .map((x) => (
                          <option key={x.kind}>{x.kind}</option>
                        ))}
                    </select>
                  </label>
                  <label>
                    {p.replaces ? "Next due date" : "First due date"}
                    <input type="date" min={db.today} {...field("anchor")} />
                  </label>
                  <label>
                    Interval (months)
                    <input
                      type="number"
                      min="1"
                      max="120"
                      {...field("months")}
                    />
                  </label>
                  <label>
                    Technician
                    <select aria-label="Technician" {...field("owner")}>
                      {db.people.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} · {s.id}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p>Available one-hour slots · MYT</p>
                <Slots
                  db={db}
                  day={p.anchor}
                  person={p.owner}
                  excludeTask={excludeTask}
                  start={p.start}
                  end={p.end}
                  onPick={(hour) =>
                    edit({
                      start: hour + ":00",
                      end: String(Number(hour) + 1).padStart(2, "0") + ":00",
                    })
                  }
                />
                <div className="fields">
                  <label>
                    Start
                    <WorkTime
                      label="Start"
                      value={p.start}
                      start
                      onChange={(start) =>
                        edit({
                          start,
                          ...(start >= p.end && {
                            end:
                              String(Number(start.slice(0, 2)) + 1).padStart(
                                2,
                                "0",
                              ) + ":00",
                          }),
                        })
                      }
                    />
                  </label>
                  <label>
                    End
                    <WorkTime
                      label="End"
                      value={p.end}
                      onChange={(end) => edit({ end })}
                    />
                  </label>
                </div>
                {past ? (
                  <p role="alert">Choose a future plan start (MYT).</p>
                ) : (
                  p.start >= p.end && (
                    <p role="alert">Choose an end after the start.</p>
                  )
                )}
                {duplicate && (
                  <div role="alert">
                    An active plan already covers this asset and service.{" "}
                    <button
                      type="button"
                      onClick={() => go("revise/" + duplicate.id)}
                    >
                      Revise {duplicate.id}
                    </button>
                  </div>
                )}
                {stale ? (
                  <div role="alert">
                    The plan changed in another session. Reopen the latest
                    revision before approval.{" "}
                    <button
                      type="button"
                      onClick={() => go("visits/" + p.replaces)}
                    >
                      View latest plan
                    </button>
                  </div>
                ) : (
                  conflict && (
                    <Conflict
                      db={db}
                      order={conflict}
                      preview={!!preview.length}
                      excludeTask={excludeTask}
                      slot={{
                        day: p.anchor,
                        person: p.owner,
                        start: p.start,
                        end: p.end,
                      }}
                      apply={(next) =>
                        edit({
                          anchor: next.day,
                          start: next.start,
                          end: next.end,
                        })
                      }
                    />
                  )
                )}
                <p className="muted">
                  {p.replaces
                    ? "Approval updates the current assignment. Completed work stays unchanged."
                    : "Approval creates the plan and assigns the first work order."}
                </p>
                {!draft && !old && (
                  <a href="./plan-template.csv" download>
                    Download sample CSV
                  </a>
                )}
              </>
            )}
          </section>
          <aside className="panel">
            <h2>Schedule</h2>
            {batch.length ? (
              <p>
                Preview checks each row against existing bookings and the other
                rows in this file.
              </p>
            ) : policy ? (
              <dl>
                <dt>Interval</dt>
                <dd>
                  Every {p.months || "…"}{" "}
                  {p.months === "1" ? "month" : "months"}
                </dd>
                <dt>Assignment</dt>
                <dd>
                  The technician receives a work order immediately on approval.
                  The end time sets the visit deadline.
                </dd>
                <dt>Proposed time · MYT</dt>
                <dd>
                  {p.anchor} · {p.start}–{p.end}
                </dd>
                <dt>Availability</dt>
                <dd>08:00–20:00. Approval checks the slot again.</dd>
                <dt>Next cycle</dt>
                <dd>
                  After verification passes, the next due date follows the
                  original schedule. If the time is taken, revise the plan to
                  book a new slot.
                </dd>
              </dl>
            ) : (
              <p role="alert">
                No policy for {p.kind}. Contact the policy owner.
              </p>
            )}
          </aside>
        </fieldset>
        {draftChanged && !busy ? (
          <p role="alert">
            Draft changed in another tab. Reopen it from Plans to see the latest
            version.
          </p>
        ) : (
          error && <p role="alert">{error}</p>
        )}
        {preview.length > 0 &&
          !draftChanged &&
          !invalid &&
          !conflict &&
          !stale && (
            <section className="panel review">
              <h2>Review before approval</h2>
              {preview.map((v) => (
                <p key={v.asset + v.kind}>
                  <b>
                    {v.asset} · {v.type} · {v.kind}
                  </b>
                  <br />
                  {p.replaces && (
                    <>
                      Update {p.replaces} · Every {p.months}{" "}
                      {p.months === "1" ? "month" : "months"}
                      <br />
                    </>
                  )}
                  Technician · {v.technician} · Due {v.due} · {v.start}–{v.end}{" "}
                  MYT
                </p>
              ))}
            </section>
          )}
        <div className="actions bottom">
          {preview.length ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => send("decline")}
              >
                Decline
              </button>
              <button
                type="button"
                className="primary"
                disabled={
                  busy || draftChanged || !!conflict || invalid || stale
                }
                onClick={() => send("approve")}
              >
                Approve
              </button>
            </>
          ) : (
            <>
              {!batch.length && (
                <button
                  type="button"
                  disabled={busy || draftChanged}
                  onClick={() => send("save_draft")}
                >
                  <Save />
                  Save draft
                </button>
              )}
              <button
                className="primary"
                disabled={
                  busy || draftChanged || !!conflict || invalid || stale
                }
              >
                Preview plan <ArrowRight />
              </button>
            </>
          )}
        </div>
      </form>
    </>
  );
}
