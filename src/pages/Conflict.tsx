import {
  addDays,
  bookingConflict,
  conflictLabel,
  fmt,
  localTime,
  myDate,
  reservedSlot,
  type Order,
  type Snapshot,
} from "../services/api";
import type { PickedSlot } from "./Schedule";

// Move past each blocking interval. Keep the original duration, including
// minute offsets, and never propose time outside a single working day.
export function nextAvailable(
  db: Snapshot,
  slot: PickedSlot,
  excludeTask?: string,
) {
  const at = (day: string, time: string) =>
    Date.parse(localTime(day + "T" + time));
  const length = at(slot.day, slot.end) - at(slot.day, slot.start);
  if (!(length > 0 && length <= 12 * 3600000)) return;
  const earliest = Math.max(
    at(slot.day, slot.start),
    Math.ceil(Date.now() / 60000) * 60000,
  );
  const first = myDate(new Date(earliest).toISOString());
  for (let i = 0; i < 31; i++) {
    const day = addDays(first, i);
    let start = Math.max(earliest, at(day, "08:00"));
    while (start + length <= at(day, "20:00")) {
      const taken = bookingConflict(
        db,
        slot.person,
        start,
        start + length,
        excludeTask,
      );
      if (!taken)
        return {
          ...slot,
          day,
          start: fmt(new Date(start).toISOString(), false),
          end: fmt(new Date(start + length).toISOString(), false),
        };
      start = Math.ceil(Date.parse(reservedSlot(taken).end) / 60000) * 60000;
    }
  }
}
export function Conflict({
  db,
  slot,
  order,
  excludeTask,
  apply,
  preview,
}: {
  db: Snapshot;
  slot: PickedSlot;
  order: Order;
  excludeTask?: string;
  apply: (next: PickedSlot) => void;
  preview: boolean;
}) {
  const suggestion = nextAvailable(db, slot, excludeTask);
  const { start, end } = reservedSlot(order);
  return (
    <div className="conflict-box" role="alert">
      <strong>
        {preview ? "Availability changed since preview" : "Booking conflict"}
      </strong>
      <div>
        {conflictLabel(db, order)} · {order.id} · {order.technician_name} ·{" "}
        {fmt(start)}–{fmt(end, false)} MYT
      </div>
      {suggestion ? (
        <button type="button" onClick={() => apply(suggestion)}>
          Use next slot · {fmt(suggestion.day)} · {suggestion.start}–
          {suggestion.end}
        </button>
      ) : (
        <div>Choose another date or technician.</div>
      )}
    </div>
  );
}
