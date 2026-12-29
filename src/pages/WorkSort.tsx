export const priorities = ["Normal", "High", "Urgent"] as const;

const options = {
  earliest: "Date",
  highest: "Priority",
};
export type SortMode = keyof typeof options;

export function SortBy({
  value,
  onChange,
}: {
  value: SortMode;
  onChange: (mode: SortMode) => void;
}) {
  return (
    <label className="work-sort">
      Sort by
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as SortMode)}
      >
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Priority({ value }: { value: string }) {
  return (
    <span className="priority" data-level={value}>
      {value}
    </span>
  );
}

const rank = (value: string) => priorities.findIndex((p) => p === value);
export function compareWork(
  mode: SortMode,
  aDue: string,
  bDue: string,
  aPriority: string,
  bPriority: string,
) {
  const due = Date.parse(aDue) - Date.parse(bDue);
  if (mode === "earliest") return due;
  return rank(bPriority) - rank(aPriority) || due;
}
