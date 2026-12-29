import { Search } from "lucide-react";

import {
  active,
  fmt,
  myDate,
  overdue,
  type Plan,
  type Task,
  type Snapshot,
} from "../services/api";

export function SearchBox({
  name,
  value,
  change,
}: {
  name: string;
  value: string;
  change: (s: string) => void;
}) {
  return (
    <div className="record-search">
      <Search aria-hidden="true" />
      <input
        type="search"
        aria-label={"Search " + name}
        placeholder={
          "Search " + name + " by ID, equipment, technician or service"
        }
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </div>
  );
}
export function matches(query: string, fields: unknown[]) {
  if (!query.trim()) return true;
  const text = fields.join(" ").toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((term) => text.includes(term));
}
function stamp(value?: string | null) {
  return value ? myDate(value) + " " + fmt(value, false) : "";
}
export function taskSource(t: Task) {
  return t.fault_id
    ? "F2 · " + t.category
    : t.plan_id || t.original_plan_id || "Manual";
}
export function taskRow(db: Snapshot, t: Task) {
  // Orders arrive newest first. Keep the last attempt on completed and returned jobs.
  const order =
    active(db, t.id) ??
    db.orders.find((o) => o.task_id === t.id && !o.cancelled);
  return {
    Task: t.id,
    Asset: t.asset,
    Equipment: t.asset_name,
    Service: t.kind,
    Source: taskSource(t),
    Fault: t.fault_id || "",
    Plan: t.plan_id || t.original_plan_id || "",
    Instructions: t.instructions || "",
    Priority: t.priority,
    OriginalDueMYT: stamp(t.original_due_at),
    WorkingDueMYT: stamp(order?.due_at),
    State: t.state,
    Overdue: overdue(db, t) ? "Yes" : "No",
    Restrictions: t.holds.join(" / "),
    WorkOrder: order?.id || "",
    TechnicianID: order?.technician || "",
    Technician: order?.technician_name || "",
    StartMYT: stamp(order?.start_at),
    EndMYT: stamp(order?.end_at),
    CompletedMYT: stamp(t.completed_at),
  };
}
export function planRow(db: Snapshot, p: Plan) {
  const visit = db.tasks.find(
    (t) => t.plan_id === p.id && !t.deleted_at && !t.completed_at,
  );
  const order = visit && active(db, visit.id);
  return {
    Plan: p.id,
    Asset: p.asset,
    Equipment: db.assets.find((a) => a.id === p.asset)?.name || "",
    Service: p.kind,
    TechnicianID: p.owner_id,
    Technician: db.people.find((s) => s.id === p.owner_id)?.name || "",
    State: p.deleted_at
      ? "Deleted"
      : p.needs_booking
        ? "Needs booking"
        : "Active",
    Anchor: p.anchor,
    IntervalMonths: p.months,
    NextDue: p.deleted_at ? "" : p.next_due,
    StartMYT: p.start_time.slice(0, 5),
    EndMYT: p.end_time.slice(0, 5),
    Task: visit?.id || "",
    WorkOrder: order?.id || "",
    TaskState: visit?.state || "",
    Revision: p.revision,
    DeletedMYT: stamp(p.deleted_at),
  };
}
