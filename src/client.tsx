import React, { useEffect, useState, useRef, useCallback } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { cloud, message, rpc, type Snapshot, type Nav } from "./services/api";

import { Handset } from "./pages/Handset";
import { client, changeView, lab, persona } from "./device";
import { Queue } from "./pages/Queue";
import { Plans, PlanForm } from "./pages/Plans";
import { Assign, Work, Bridge } from "./pages/Work";
import "./styles.css";
import "./mobile.css";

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
    const channel =
      import.meta.env.MODE === "sandbox"
        ? null
        : cloud
            .channel("demo-" + persona)
            .on(
              "postgres_changes",
              {
                event: "*",
                schema: "public",
                table: "f3_demo_changes",
                filter: "lab=eq." + lab,
              },
              refresh,
            )
            .subscribe((state) => {
              connected(state === "SUBSCRIBED");
              if (state === "SUBSCRIBED") refresh();
            });
    const timer = setInterval(refresh, 20000);
    const hash = () => {
      route(location.hash.slice(1));
      if (!location.hash)
        requestAnimationFrame(() => window.scrollTo(0, listScroll.current));
      else window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", hash);
    window.addEventListener("online", refresh);
    return () => {
      latest.current = null;
      clearInterval(timer);
      window.removeEventListener("hashchange", hash);
      window.removeEventListener("online", refresh);
      if (channel) cloud.removeChannel(channel);
    };
  }, [refresh]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => notify(""), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  const go: Nav = async (dest, msg) => {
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
    plans = ["plans", "plan", "revise", "draft"].includes(mode);
  const t = db?.tasks.find((x) => x.id === id);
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
    if (s.user.role === "integration") return <Bridge {...props} />;
    if (mode === "work" && t) return <Work {...props} task={t} />;
    if (mgr && mode === "assign" && t)
      return <Assign {...props} task={t} key={t.id} />;
    if (mgr && mode === "plans") return <Plans {...props} />;
    if (mgr && plans)
      return <PlanEditor {...props} route={mode} id={id} key={path} />;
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
              aria-current={!events && !plans}
              onClick={() => (events ? changeView("desktop") : go(""))}
            >
              Task queue
            </button>
            <button
              aria-current={!events && plans}
              onClick={() => (events ? changeView("plans") : go("plans"))}
            >
              Plans
            </button>
            <button
              aria-current={events}
              onClick={() => !events && changeView("events")}
            >
              Events
            </button>
          </nav>
          <div className="profile">
            {db && (
              <div>
                {mgr ? (
                  <select
                    aria-label="Demo manager"
                    value={persona.slice(-1)}
                    onChange={(e) => changeView("desktop", e.target.value)}
                  >
                    <option value="1">
                      {lab === "QA" ? "QA Manager A" : "Nadia Tan"}
                    </option>
                    <option value="2">
                      {lab === "QA" ? "QA Manager B" : "H. Wong"}
                    </option>
                  </select>
                ) : (
                  <strong>{db.user.name}</strong>
                )}
                <span>{mgr ? "Lab manager" : "Integration"}</span>
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="workspace">
        {err && (
          <div role="alert">
            {err} <button onClick={refresh}>Retry</button>
          </div>
        )}
        {toast && <div role="status">{toast}</div>}
        {db ? (
          <>
            {path && mode !== "plans" && (
              <button
                className="link back"
                onClick={() => go(plans ? "plans" : "")}
              >
                <ArrowLeft />
                Back to {plans ? "plans" : "queue"}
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
createRoot(document.getElementById("root")!).render(<App />);
