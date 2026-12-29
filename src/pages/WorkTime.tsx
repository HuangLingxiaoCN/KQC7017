import { useState } from "react";

export const slotHours = Array.from({ length: 12 }, (_, i) =>
  String(i + 8).padStart(2, "0"),
);
const minutes = Array.from({ length: 60 }, (_, i) =>
  String(i).padStart(2, "0"),
);

export function WorkTime({
  label,
  value,
  onChange,
  start = false,
}: {
  label: string;
  value: string;
  onChange: (time: string) => void;
  start?: boolean;
}) {
  const [hour, minute] = value.split(":");
  return (
    <span className="work-time">
      <select
        required
        aria-label={label + " hour"}
        value={hour}
        onChange={(e) =>
          onChange(
            e.target.value + ":" + (e.target.value === "20" ? "00" : minute),
          )
        }
      >
        {(start ? slotHours : [...slotHours, "20"]).map((h) => (
          <option key={h}>{h}</option>
        ))}
      </select>
      <span>:</span>
      <select
        required
        aria-label={label + " minute"}
        value={minute}
        onChange={(e) => onChange(hour + ":" + e.target.value)}
      >
        {(hour === "20" ? ["00"] : minutes).map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
    </span>
  );
}

export function Deadline({
  label,
  name,
  min,
  initial,
  value,
  onChange,
}: {
  label: string;
  name?: string;
  min?: string;
  initial?: string;
  value?: string;
  onChange?: (value: string) => void;
}) {
  const [saved, setSaved] = useState(initial ?? "");
  const [date, time] = (value ?? saved).split("T");
  const update = onChange ?? setSaved;
  const valid = time >= "08:00" && time <= "20:00";
  return (
    <div className="deadline" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="deadline-controls">
        <input
          aria-label={label + " date"}
          required
          type="date"
          min={min}
          value={date}
          onChange={(e) => update(e.target.value + "T" + time)}
        />
        <WorkTime
          label={label}
          value={valid ? time : "17:00"}
          onChange={(t) => update(date + "T" + t)}
        />
      </div>
      {!valid && (
        <small>
          Previous time outside working hours. Saving sets 17:00 unless you
          choose another time.
        </small>
      )}
      {name && (
        <input
          type="hidden"
          name={name}
          value={date + "T" + (valid ? time : "17:00")}
        />
      )}
    </div>
  );
}
