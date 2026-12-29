import React, { useEffect, useState, useRef, useCallback } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ArrowLeft, RefreshCw } from "lucide-react";
import {
  onExpiry,
  watchChanges,
  signOut,
  signedIn,
  message,
  rpc,
  type Snapshot,
  type Nav,
} from "./services/api";

import { Handset } from "./pages/Handset";
import { client, changeView } from "./device";
import { Schedule, readSlot } from "./pages/Schedule";
import { Activity } from "./pages/Activity";
import { Dashboard } from "./pages/Dashboard";
import { Queue, TaskForm } from "./pages/Queue";
import { Plans, PlanForm, PlanWork } from "./pages/Plans";
import { Assign, Work, Bridge } from "./pages/Work";
import "./styles.css";
import "./mobile.css";
import { Login } from "./pages/Login";
import "./login.css";
import "./manager.css";
import "./export.css";

// A pristine editor follows server revisions. Pin its key on the first edit
// until the user leaves this route, including while a save is in flight.
function PlanEditor(
  props: Omit<React.ComponentProps<typeof PlanForm>, "onEdit">,
) {
  const version =
    props.route === "draft"
      ? props.db.drafts.find((d) => d.id === props.id)?.updated_at
      : props.route === "revise"
        ? String(props.db.plans.find((p) => p.id === props.id)?.revision)
        : undefined;
  const [pinned, pin] = useState<string>();
  return (
    <PlanForm
      {...props}
      key={pinned ?? version}
      onEdit={() => pin((current) => current ?? version)}
    />
  );
}

function App() {
  const [db, update] = useState<Snapshot>(),
    [err, fail] = useState(""),
    [path, route] = useState(location.hash.slice(1)),
    [toast, notify] = useState(""),
    [live, connected] = useState(false);
  const latest = useRef<Promise<Snapshot | undefined> | null>(null);
  const listScroll = useRef(0);
  const returnTo = useRef("");
  const dirty = useRef(false);
  const leave = useCallback(() => {
    if (
      dirty.current &&
      !window.confirm("Discard unsaved changes and leave this form?")
    )
      return false;
    dirty.current = false;
    return true;
  }, []);
  function trackEdit(target: EventTarget) {
    if (target instanceof Element && target.closest("form[data-editor]"))
      dirty.current = true;
  }
  const refresh = useCallback(() => {
    // A realtime refresh can overtake a post-write read. Its result must
    // also settle the waiting navigation, even if the older request failed.
    const read: Promise<Snapshot | undefined> = rpc<Snapshot>("dashboard").then(
      (next) => {
        if (latest.current !== read) return latest.current ?? undefined;
        update(next);
        fail("");
        return next;
      },
      (e) => {
        if (latest.current !== read) return latest.current ?? undefined;
        fail(message(e));
        return undefined;
      },
    );
    latest.current = read;
    return read;
  }, []);
  useEffect(() => {
    refresh();
    const unsubscribe = watchChanges(refresh, connected);
    const timer = setInterval(refresh, 20000);
    const offline = () => {
      connected(false);
      fail("Offline. Showing the last available data. Reconnect and retry.");
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    const hash = (event: HashChangeEvent) => {
      if (!leave()) {
        history.replaceState(null, "", event.oldURL);
        return;
      }
      route(location.hash.slice(1));
      if (!location.hash)
        requestAnimationFrame(() => window.scrollTo(0, listScroll.current));
      else window.scrollTo(0, 0);
    };
    window.addEventListener("offline", offline);
    window.addEventListener("beforeunload", warn);
    window.addEventListener("hashchange", hash);
    window.addEventListener("online", refresh);
    return () => {
      latest.current = null;
      clearInterval(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("hashchange", hash);
      window.removeEventListener("online", refresh);
      unsubscribe();
    };
  }, [refresh, leave]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => notify(""), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  const go: Nav = async (dest, msg) => {
    if (!msg && dest !== path && !leave()) return;
    if (msg) dirty.current = false;
    if (
      ["activity", "schedule", "dashboard"].includes(path.split("/")[0]) &&
      /^(work|assign|visits|plan|revise)\//.test(dest)
    )
      returnTo.current = path;
    else if (!msg || !dest.startsWith("work/")) returnTo.current = "";
    if (!path) listScroll.current = window.scrollY;
    if (!msg) {
      notify("");
      location.hash = dest;
      return;
    }
    const next = await refresh();
    if (location.hash.slice(1) !== path) return;
    // Commit the destination and snapshot together before another click.
    // A failed read after a successful write must only offer a read retry.
    flushSync(() => {
      update(next);
      if (!next) fail(msg + " Latest data unavailable. Retry to reload.");
      notify(next ? msg : "");
      route(dest);
      location.hash = dest;
    });
  };
  const [mode, id] = path.split("/"),
    events = client === "events",
    mgr = db?.user.role === "manager",
    tech = db?.user.role === "technician",
    t = db?.tasks.find((x) => x.id === id),
    parent = (mode === "work" || mode === "assign") && t?.plan_id,
    plans =
      !!parent || ["plans", "plan", "revise", "draft", "visits"].includes(mode);

  useEffect(() => {
    document.documentElement.classList.toggle(
      "mobile-ui",
      tech || client === "phone",
    );
    return () => document.documentElement.classList.remove("mobile-ui");
  }, [tech]);
  if (db && (tech || client === "phone"))
    return <Handset {...{ db, live, err, refresh, path, go }} />;
  function page(s: Snapshot) {
    const props = { db: s, go };
    const parts = path.split("/");
    if (mgr && mode === "activity") return <Activity {...props} />;
    if (mgr && mode === "schedule")
      return <Schedule {...props} params={parts.slice(1)} />;
    if (s.user.role === "integration") return <Bridge {...props} />;
    if (mode === "work" && t) return <Work {...props} task={t} />;
    if (mgr && mode === "assign" && t && !t.plan_id && !t.original_plan_id)
      return (
        <Assign
          {...props}
          task={t}
          key={path}
          slot={readSlot(parts.slice(2), s)}
        />
      );
    if (
      mgr &&
      mode === "task" &&
      (!id || (t && !t.plan_id && !t.original_plan_id))
    )
      return <TaskForm {...props} task={t} key={path} />;
    if (mgr && mode === "visits") return <PlanWork {...props} id={id} />;
    if (mgr && mode === "dashboard") return <Dashboard {...props} />;
    if (mgr && mode === "plans") return <Plans {...props} />;
    if (mgr && plans)
      return (
        <PlanEditor
          {...props}
          route={mode}
          id={id}
          key={path}
          slot={mode === "plan" ? readSlot(parts.slice(1), s) : undefined}
        />
      );
    return (
      <p className="panel">This record is unavailable for your account.</p>
    );
  }
  return (
    <>
      <header>
        <div className="bar">
          <div className="brand">
            <img alt="" src="./mark.svg" />
            Labwork<span>Demo lab</span>
          </div>
          <nav>
            <button
              aria-current={!events && mode === "dashboard"}
              onClick={() =>
                events ? changeView("dashboard") : go("dashboard")
              }
            >
              Dashboard
            </button>
            <button
              aria-current={
                !events &&
                !plans &&
                !["dashboard", "schedule", "activity"].includes(mode)
              }
              onClick={() => (events ? changeView("desktop") : go(""))}
            >
              Tasks
            </button>
            <button
              aria-current={!events && plans}
              onClick={() => (events ? changeView("plans") : go("plans"))}
            >
              Plans
            </button>
            <button
              aria-current={!events && mode === "schedule"}
              onClick={() => (events ? changeView("schedule") : go("schedule"))}
            >
              Schedule
            </button>
            <button
              aria-current={!events && mode === "activity"}
              onClick={() => (events ? changeView("activity") : go("activity"))}
            >
              Activity Log
            </button>
            <button
              aria-current={events}
              onClick={() => !events && leave() && changeView("events")}
            >
              Events
            </button>
          </nav>
          <div className="profile">
            <div>
              <strong>{db?.operator ?? db?.user.name}</strong>
              <span>{events ? "Event simulator" : "Lab manager"}</span>
            </div>
            <button
              className="signout"
              onClick={() => {
                if (leave()) void signOut();
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main
        className="workspace"
        onChangeCapture={(e) => trackEdit(e.target)}
        onClickCapture={(e) => {
          if (
            e.target instanceof Element &&
            e.target.closest(".slots button,.conflict-box button")
          )
            trackEdit(e.target);
        }}
      >
        {err && (
          <div role="alert">
            {err} <button onClick={refresh}>Retry</button>
          </div>
        )}
        {toast && <div role="status">{toast}</div>}
        {db ? (
          <>
            {path &&
              !["plans", "dashboard", "schedule", "activity"].includes(
                mode,
              ) && (
                <button
                  className="link back"
                  onClick={() =>
                    go(
                      returnTo.current ||
                        (parent ? "visits/" + parent : plans ? "plans" : ""),
                    )
                  }
                >
                  <ArrowLeft />
                  Back to{" "}
                  {returnTo.current
                    ? returnTo.current === "activity"
                      ? "activity log"
                      : returnTo.current.split("/")[0]
                    : parent
                      ? "plan details"
                      : plans
                        ? "plans"
                        : "tasks"}
                </button>
              )}
            <div hidden={!!path}>{mgr && <Queue db={db} go={go} />}</div>
            {(path || db.user.role === "integration") && page(db)}
            <footer>
              <span className={live && !err ? "dot online" : "dot"}>
                {err
                  ? "Connection interrupted"
                  : live
                    ? "Live updates"
                    : "Periodic updates"}
              </span>
              <button className="link" onClick={refresh}>
                <RefreshCw />
                Refresh
              </button>
            </footer>
          </>
        ) : (
          !err && (
            <p>Loading {client === "phone" ? "work orders" : "lab records"}…</p>
          )
        )}
      </main>
    </>
  );
}
function SessionGate() {
  const [active, setActive] = useState(signedIn);
  useEffect(() => onExpiry(() => setActive(false)), []);
  useEffect(() => {
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  return active ? <App /> : <Login onSuccess={() => setActive(true)} />;
}
createRoot(document.getElementById("root")!).render(<SessionGate />);
