import { useState } from "react";
import { PageSize, Pagination, usePagination } from "./Pagination";
import Papa from "papaparse";
import { FileUp, Trash2, Plus, Save, ArrowRight } from "lucide-react";
import {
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
  release: string;
  reminder: string;
  escalation: string;
};
export function Plans({ db, go }: Page) {
  const [error, fail] = useState("");
  const [busy, spin] = useState(false);
  const schedules = db.plans.filter(
    (plan) => !plan.deleted_at && !plan.active_to,
  );
  const deleted = db.plans
    .filter((plan) => plan.deleted_at)
    .sort((a, b) => Date.parse(b.deleted_at!) - Date.parse(a.deleted_at!));
  const [history, showHistory] = useState(false);
  const activePages = usePagination(schedules, "active");
  const historyPages = usePagination(deleted, "history");
  const paging = history ? historyPages : activePages;
  async function changeSchedule(
    plan: Plan,
    action: "restore_plan" | "delete_plan" | "purge_plan",
  ) {
    if (busy) return;
    const { id, asset, revision } = plan;
    const label = `${id} (${asset})`;
    const prompts = {
      delete_plan: `Move ${label} to Plan history? Future releases will stop. Existing tasks will stay unchanged.`,
      restore_plan: `Restore ${label} to Active plans? Pending releases will resume.`,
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
  async function remove(id: string) {
    if (busy || !confirm("Permanently delete this draft?")) return;
    spin(true);
    fail("");
    try {
      await rpc("delete_draft", { id });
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
          <small>{db.lab}</small>
          <h1>Maintenance plans</h1>
        </div>
        <button className="primary" disabled={busy} onClick={() => go("plan")}>
          <Plus />
          New plan
        </button>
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
                onClick={() => remove(d.id)}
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
          <PageSize paging={paging} />
        </div>
        {!paging.total && (
          <p className="empty">
            {history ? "No deleted plans." : "No active plans."}
          </p>
        )}
        {paging.rows.map((p) => (
          <div className="list" key={p.id}>
            <b>
              {p.id} · {p.asset}
            </b>
            <span>
              {p.kind} · Every {p.months} {p.months === 1 ? "month" : "months"}
            </span>
            {history ? (
              <>
                <span>Deleted {fmt(p.deleted_at!)}</span>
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
                <span>Next due {p.next_due}</span>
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
export function PlanForm({
  db,
  go,
  route,
  id,
  onEdit,
}: Page & { route: string; id: string; onEdit: () => void }) {
  const draft = db.drafts.find((x) => x.id === id),
    old = db.plans.find((x) => x.id === id && !x.active_to && !x.deleted_at);
  const [p, set] = useState<Proposal>(
    draft?.proposal || {
      asset:
        old?.asset ||
        db.assets.find((x) => x.id === "OSC-04")?.id ||
        db.assets[0]?.id,
      kind: old?.kind || "Calibration",
      owner: old?.owner_id || db.people[0]?.id,
      months: String(old?.months || 6),
      lead: String(old?.lead ?? 7),
      anchor: old
        ? old.next_due < db.today
          ? db.today
          : old.next_due
        : addDays(db.today, 14),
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
  const field = (k: keyof Proposal) => ({
    required: true,
    value: p[k] || "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      onEdit();
      set({ ...p, [k]: e.target.value });
      show([]);
      fail("");
    },
  });
  async function send(
    action: "save_draft" | "approve" | "preview_plan" | "decline",
  ) {
    if (busy) return;
    if (action !== "preview_plan") onEdit();
    spin(true);
    fail("");
    try {
      if (action === "decline") {
        await go("plans", "Approval declined. Existing plans unchanged.");
        return;
      }
      if (action === "save_draft") {
        await rpc(action, { id: draft?.id, proposal: p });
        await go("plans", "Draft saved.");
        return;
      }
      const result = await rpc<Preview[]>(action, {
        source: batch.length ? "csv" : "form",
        rows: batch.length ? batch : [p],
        draft: draft?.id,
      });
      if (action === "approve")
        await go(
          "plans",
          (p.replaces ? "Updated " : "Approved ") +
            result.map((v) => v.id + " · next due " + v.due).join(", "),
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
    const r = Papa.parse<Proposal>(await file.text(), {
      header: true,
      skipEmptyLines: true,
      transform: (v) => v.trim(),
    });
    if (r.errors.length) {
      const first = r.errors[0];
      return fail("CSV row " + ((first.row ?? 0) + 2) + " · " + first.message);
    }
    if (
      !r.data.length ||
      r.meta.fields?.join(",") !== "asset,kind,anchor,months,lead,owner"
    )
      return fail("Use the six headers in the sample CSV and check each row.");
    load(r.data);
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
        onSubmit={(e) => {
          e.preventDefault();
          send("preview_plan");
        }}
      >
        <div className="split">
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
                    Row {i + 2} · {b.asset} · {b.kind} · {b.anchor} · {b.months}{" "}
                    mo · {b.lead} d · {b.owner}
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
                    <select disabled={!!p.replaces} {...field("asset")}>
                      {db.assets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.id} · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Service category
                    <select disabled={!!p.replaces} {...field("kind")}>
                      <option>Calibration</option>
                      <option>Preventive</option>
                      <option>Inspection</option>
                    </select>
                  </label>
                  <label>
                    First due date
                    <input type="date" {...field("anchor")} />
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
                    Release lead (days)
                    <input type="number" min="0" max="90" {...field("lead")} />
                  </label>
                  <label>
                    Plan owner
                    <select {...field("owner")}>
                      {db.people.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} · {s.id}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="muted">
                  {p.replaces
                    ? "Approval updates this plan in place. Existing task deadlines stay unchanged."
                    : "Approval creates a recurring schedule."}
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
            <h2>Category policy</h2>
            {batch.length ? (
              <p>Preview to check each imported category.</p>
            ) : policy ? (
              <dl>
                <dt>Service</dt>
                <dd>{p.kind}</dd>
                <dt>Remind before deadline</dt>
                <dd>{policy.reminder_lead}</dd>
                <dt>Escalate after deadline</dt>
                <dd>{policy.escalate_after}</dd>
              </dl>
            ) : (
              <p role="alert">
                No policy for {p.kind}. Contact the policy owner.
              </p>
            )}
          </aside>
        </div>
        {error && <p role="alert">{error}</p>}
        {preview.length > 0 && (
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
                Release {v.release} · Due {v.due}
                <br />
                Reminder {v.reminder} before · Escalation {v.escalation} after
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
                disabled={busy}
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
                  disabled={busy}
                  onClick={() => send("save_draft")}
                >
                  <Save />
                  Save draft
                </button>
              )}
              <button className="primary" disabled={busy}>
                Preview plan <ArrowRight />
              </button>
            </>
          )}
        </div>
      </form>
    </>
  );
}
