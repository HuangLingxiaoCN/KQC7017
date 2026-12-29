import { client, role } from "../device";
import { createClient } from "@supabase/supabase-js";
const local = import.meta.env.MODE === "sandbox";
const root = local ? "." : import.meta.env.VITE_SUPABASE_URL;
const cloud = local
  ? null
  : createClient(root, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

// The public revision row contains no orders or staff data. Reload via the session API.
export function watchChanges(
  refresh: () => void,
  connected: (ready: boolean) => void,
) {
  if (cloud) {
    const channel = cloud
      .channel("labwork-" + client)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "f3_demo_changes",
          filter: "lab=eq.EL",
        },
        refresh,
      )
      .subscribe((status) => {
        connected(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") refresh();
      });
    return () => {
      void cloud.removeChannel(channel);
    };
  }
  const stream = new EventSource("./local-revision");
  stream.onopen = () => {
    connected(true);
    refresh();
  };
  stream.onmessage = refresh;
  stream.onerror = () => connected(false);
  return () => stream.close();
}
const slot = "labwork.session." + role;
export const signedIn = () => !!sessionStorage.getItem(slot);
const expired = "labwork:expired";
export function onExpiry(callback: () => void) {
  window.addEventListener(expired, callback);
  return () => window.removeEventListener(expired, callback);
}
function forget() {
  sessionStorage.removeItem(slot);
  history.replaceState(null, "", location.pathname + "?client=" + client);
  window.dispatchEvent(new Event(expired));
}
async function request(name: string, body: Record<string, unknown>) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (!local) headers.apikey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const response = await fetch(root + "/rest/v1/rpc/" + name, {
    method: "POST",
    cache: "no-store",
    keepalive: body.action === "sign_out",
    credentials: "omit",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.headers.get("Content-Type")?.includes("application/json"))
    throw Error(
      local
        ? "Start the local lab with npm run local."
        : "The lab service is unavailable. Please try again.",
    );
  const result = await response.json();
  if (!response.ok) {
    if (
      (response.status === 401 || result.code === "28000") &&
      body.session_key === sessionStorage.getItem(slot)
    )
      forget();
    throw Error(result.message || "Request failed.");
  }
  return result;
}
export async function signIn(email: string, password: string) {
  const result = await request("f3_sign_in", {
    email_input: email,
    password_input: password,
    required_role: role,
  });
  if (!result.session)
    throw Error(
      "Check your email, password and role. After five failed attempts, wait 30 seconds.",
    );
  sessionStorage.setItem(slot, result.session);
}
export async function signOut() {
  const session_key = sessionStorage.getItem(slot);
  forget();
  if (session_key)
    await request("f3_session_api", { session_key, action: "sign_out" }).catch(
      () => {},
    );
}
export async function rpc<T>(
  action: string,
  payload: unknown = {},
): Promise<T> {
  const session_key = sessionStorage.getItem(slot);
  if (!session_key) throw Error("Sign in required.");
  const result = await request("f3_session_api", {
    session_key,
    action,
    payload,
    events_view: client === "events",
  });
  if (session_key !== sessionStorage.getItem(slot))
    throw Error("Session changed.");
  return result;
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
  revision?: number;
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
  deleted_at: string | null;
  revision: number;
};
export type Task = {
  id: string;
  asset: string;
  kind: string;
  asset_name: string;
  fault_id: string;
  plan_id: string | null;
  original_plan_id: string | null;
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
  operator?: string;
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
export type Nav = (route: string, message?: string) => Promise<void>;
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
