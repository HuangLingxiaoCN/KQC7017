// Loopback-only application. The browser has no DB credentials or direct SQL channel.
import { build, preview } from "vite";

export async function serveLocal(pool, testMode = false) {
  const host = "127.0.0.1",
    port = testMode ? 4189 : Number(process.env.LABWORK_PORT || 4173);
  const origin = "http://" + host + ":" + port;
  const config = {
    configLoader: "runner",
    mode: "sandbox",
    envFile: false,
    logLevel: "warn",
    build: { outDir: testMode ? "tmp/auth-test" : "tmp/auth-preview-" + port },
  };
  await build(config);
  const listeners = new Set();
  const watcher = await pool.connect();
  try {
    await watcher.query(`
    create function f3_demo.local_revision() returns trigger language plpgsql as $$
    begin perform pg_notify('local_revision','changed'); return new; end $$;
    create trigger local_notice after insert or update on public.f3_demo_changes
    for each row execute function f3_demo.local_revision();
    listen local_revision;
  `);
    watcher.on("notification", () => {
      for (const res of listeners) res.write("data: refresh\n\n");
    });
    const server = await preview({
      ...config,
      preview: { host, port, strictPort: true, cors: false, open: false },
      plugins: [
        {
          name: "local-assessment",
          configurePreviewServer({ middlewares }) {
            middlewares.use(async (req, res, next) => {
              if (req.headers.host !== host + ":" + port)
                return res.writeHead(403).end();
              res.setHeader("Referrer-Policy", "no-referrer");
              res.setHeader("X-Content-Type-Options", "nosniff");
              res.setHeader("X-Frame-Options", "SAMEORIGIN");
              res.setHeader("Cache-Control", "no-store");
              if (req.url === "/local-revision" && req.method === "GET") {
                if (req.headers["sec-fetch-site"] === "cross-site")
                  return res.writeHead(403).end();
                res.writeHead(200, { "Content-Type": "text/event-stream" });
                res.write(": connected\n\n");
                listeners.add(res);
                res.on("close", () => listeners.delete(res));
                return;
              }
              if (!req.url?.startsWith("/rest/")) return next();
              if (
                req.method !== "POST" ||
                req.headers.origin !== origin ||
                req.headers["content-type"]?.split(";")[0] !==
                  "application/json"
              )
                return res.writeHead(403).end();
              res.setHeader("Content-Type", "application/json");
              const login = req.url === "/rest/v1/rpc/f3_sign_in";
              if (!login && req.url !== "/rest/v1/rpc/f3_session_api")
                return res
                  .writeHead(404)
                  .end('{"message":"Unknown endpoint."}');
              let db;
              try {
                let body = "";
                req.setEncoding("utf8");
                for await (const chunk of req) {
                  body += chunk;
                  if (body.length > 100000) return res.writeHead(413).end();
                }
                const input = JSON.parse(body);
                const params = login
                  ? [
                      input.email_input,
                      input.password_input,
                      input.required_role,
                    ]
                  : [
                      input.session_key,
                      input.action,
                      input.payload ?? {},
                      input.events_view === true,
                    ];
                if (
                  typeof params[0] !== "string" ||
                  typeof params[1] !== "string" ||
                  (login && typeof params[2] !== "string")
                )
                  return res.writeHead(400).end();
                db = await pool.connect();
                await db.query("begin");
                await db.query("set local role anon");
                const result = await db.query(
                  login
                    ? "select public.f3_sign_in($1,$2,$3) as value"
                    : "select public.f3_session_api($1,$2,$3,$4) as value",
                  params,
                );
                await db.query("commit");
                res.end(JSON.stringify(result.rows[0].value));
              } catch (e) {
                if (db) await db.query("rollback").catch(() => {});
                const status =
                  e.code === "28000" ? 401 : e.code === "42501" ? 403 : 400;
                res.statusCode = status;
                res.end(
                  JSON.stringify({
                    message: ["P0001", "42501", "28000", "23P01"].includes(
                      e.code,
                    )
                      ? e.message
                      : "Check the submitted values.",
                    code: e.code,
                  }),
                );
              } finally {
                db?.release();
              }
            });
          },
        },
      ],
    });
    const timer = setInterval(
      () =>
        pool
          .query("select f3_demo.tick()")
          .catch(() => console.error("Scheduler unavailable.")),
      15000,
    );
    console.log("Local Labwork", origin + "/");
    try {
      if (process.argv.includes("--check-login")) {
        const { verify } = await import("../tests/login.mjs");
        await import("../tests/overview.mjs");
        await verify(origin);
        await import("../tests/plans-ui.mjs");
        await import("../tests/pagination.mjs");
        await import("../tests/work-sort.mjs");
        await import("../tests/manager.mjs");
        await import("../tests/phone-search.mjs");
        process.env.F3_URL = origin + "/";
        await import("../tests/dual.mjs");
      } else {
        await new Promise((resolve) => {
          process.once("SIGINT", resolve);
          process.once("SIGTERM", resolve);
        });
      }
    } finally {
      clearInterval(timer);
      for (const res of listeners) res.end();
      await server.close();
    }
  } finally {
    watcher.release(true);
  }
}
