import React, { useEffect, useState, useRef, useCallback } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, LogOut, RefreshCw } from "lucide-react";
import { cloud, message, rpc, type Snapshot, type Nav } from "./services/api";
import { Brand, Login } from "./pages/Login";
import { Handset } from "./pages/Handset";
import { client } from "./device";
import { Queue } from "./pages/Queue";
import { Plans, PlanForm } from "./pages/Plans";
import { Assign, Work, Bridge } from "./pages/Work";
import "./styles.css";
import "./mobile.css";
function App() {
  const [uid, set] = useState<string | null>();
  useEffect(() => {
    const { data } = cloud.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_OUT") location.hash = "";
      set(s?.user.id || null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return uid === undefined ? (
    <p className="empty">Connecting…</p>
  ) : uid ? (
    <Lab key={uid} uid={uid} />
  ) : (
    <Login />
  );
}
function Lab({ uid }: { uid: string }) {
  const [db, update] = useState<Snapshot>(),
    [err, fail] = useState(""),
    [path, route] = useState(location.hash.slice(1)),
    [toast, notify] = useState(""),
    [live, connected] = useState(false);
  const seq = useRef(0);
  const listScroll = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++seq.current;
    try {
      const next = await rpc<Snapshot>("dashboard");
      if (id === seq.current) {
        update(next);
        fail("");
      }
    } catch (e) {
      if (id === seq.current) {
        fail(message(e));
        if (message(e).includes("membership")) update(undefined);
      }
    }
  }, []);
  useEffect(() => {
    refresh();
    const channel = cloud
      .channel("lab-" + uid)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "f3_changes",
          filter: "uid=eq." + uid,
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
      seq.current++;
      clearInterval(timer);
      window.removeEventListener("hashchange", hash);
      window.removeEventListener("online", refresh);
      cloud.removeChannel(channel);
    };
  }, [uid, refresh]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => notify(""), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  const go: Nav = (dest, msg) => {
    if (!path) listScroll.current = window.scrollY;
    if (msg) refresh();
    notify(msg || "");
    location.hash = dest;
  };
  const [mode, id] = path.split("/"),
    mgr = db?.user.role === "manager",
    tech = db?.user.role === "technician",
    plans = ["plans", "plan", "revise", "draft"].includes(mode);
  const t = db?.tasks.find((x) => x.id === id);
  const logout = async () => {
    const { error } = await cloud.auth.signOut({ scope: "local" });
    if (error) fail(error.message);
  };
  useEffect(() => {
    document.documentElement.classList.toggle(
      "mobile-ui",
      tech || client === "phone",
    );
    return () => document.documentElement.classList.remove("mobile-ui");
  }, [tech]);
  if (db && (tech || client === "phone"))
    return <Handset {...{ db, live, err, refresh, logout, path, go }} />;
  function page(s: Snapshot) {
    const props = { db: s, go };
    if (s.user.role === "integration") return <Bridge {...props} />;
    if (mode === "work" && t) return <Work {...props} task={t} />;
    if (mgr && mode === "assign" && t)
      return <Assign {...props} task={t} key={t.id} />;
    if (mgr && mode === "plans") return <Plans {...props} />;
    if (mgr && plans)
      return <PlanForm {...props} route={mode} id={id} key={path} />;
    return (
      <p className="panel">This record is unavailable for your account.</p>
    );
  }
  return (
    <>
      <header>
        <div className="bar">
          <Brand />
          {mgr && (
            <nav>
              <button aria-current={!plans} onClick={() => go("")}>
                Task queue
              </button>
              <button aria-current={plans} onClick={() => go("plans")}>
                Plans
              </button>
            </nav>
          )}
          <div className="profile">
            {db && (
              <div>
                <strong>{db.user.name}</strong>
                <span>{mgr ? "Lab manager" : "Integration"}</span>
              </div>
            )}
            <button
              aria-label="Sign out"
              title="Sign out"
              className="icon"
              onClick={logout}
            >
              <LogOut />
            </button>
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
          !err && <p>Loading lab records…</p>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
