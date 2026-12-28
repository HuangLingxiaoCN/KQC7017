import { createClient } from "@supabase/supabase-js";
import { client } from "../device";
// Keep each pane and each new browser tab independent, including Auth broadcasts.
// Reloading the same tab restores its session. Server permissions still come from staff.
const pane =
  client === "phone" ? "phone" : client === "desktop" ? "desktop" : "direct";
const slot = "kqc7017-" + pane;
const instance = sessionStorage.getItem(slot) || crypto.randomUUID();
sessionStorage.setItem(slot, instance);
export const cloud = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      detectSessionInUrl: false,
      storage: sessionStorage,
      storageKey: slot + "-" + instance,
    },
  },
);
export async function rpc<T>(
  action: string,
  payload: unknown = {},
): Promise<T> {
  const { data, error } = await cloud.rpc("f3_api", { action, payload });
  if (error) throw Error(error.message);
  return data;
}
export type Person = {
  id: string;
  name: string;
  role: "manager" | "technician" | "integration";
};
export type Asset = {
  id: string;
  name: string;
  asset_type: string;
  holds: string[];
};
export type Proposal = {
  asset: string;
  kind: string;
  owner: string;
  anchor: string;
  months: string;
  lead: string;
  replaces?: string;
};
export type Plan = {
  id: string;
  asset: string;
  kind: string;
  owner_id: string;
  anchor: string;
  months: number;
  lead: number;
  next_due: string;
  active_to: string | null;
};
export type Task = {
  id: string;
  asset: string;
  kind: string;
  asset_name: string;
  fault_id: string;
  plan_id: string;
  state: string;
  category: string;
  priority: string;
  original_due_at: string;
  holds: string[];
  version: number;
};
export type Order = {
  id: string;
  task_id: string;
  technician: string;
  technician_name: string;
  start_at: string;
  end_at: string;
  due_at: string;
  ended_at: string | null;
};
export type Snapshot = {
  user: Person;
  today: string;
  lab: string;
  tasks: Task[];
  orders: Order[];
  assets: Asset[];
  plans: Plan[];
  people: Person[];
  events: {
    id: string;
    order_id: string;
    kind: string;
    event_at: string;
    evidence_ref: string;
    reason: string;
  }[];
  policies: { kind: string; reminder_lead: string; escalate_after: string }[];
  drafts: { id: string; proposal: Proposal; updated_at: string }[];
  notices: { id: string; task_id: string; kind: string; due_at: string }[];
};
export type Nav = (route: string, message?: string) => void;
export type Page = { db: Snapshot; go: Nav };
export function myDate(s: string) {
  return new Date(new Date(s).getTime() + 28800000).toISOString().slice(0, 10);
}
export function addDays(s: string, n: number) {
  return new Date(Date.parse(s) + 86400000 * n).toISOString().slice(0, 10);
}
export function fmt(s: string, date = true) {
  return new Date(s).toLocaleString("en-GB", {
    ...(date
      ? ({ day: "numeric", month: "short", year: "numeric" } as const)
      : {}),
    ...(s.includes("T")
      ? ({ hour: "2-digit", minute: "2-digit", hour12: false } as const)
      : {}),
    timeZone: "Asia/Kuala_Lumpur",
  });
}
export const active = (db: Snapshot, id: string) =>
  db.orders.find((o) => o.task_id === id && !o.ended_at);
export const overdue = (db: Snapshot, t: Task) =>
  t.state !== "Completed" &&
  Date.parse(active(db, t.id)?.due_at || t.original_due_at) < Date.now();
export const message = (e: unknown) =>
  e instanceof Error ? e.message : "Could not reach the lab. Please retry.";
export const localTime = (s: string) =>
  s.length === 16 ? s + ":00+08:00" : s + "+08:00";
