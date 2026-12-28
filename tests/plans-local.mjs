// Run the real demo RPC against an isolated, disposable PostgreSQL cluster.
import { build, preview } from "vite";
export async function previewPlans(pool) {
  const host = "127.0.0.1";
  const port = 4189;
  const origin = "http://" + host + ":" + port;
  const outDir = "tmp/plans-preview";
  const config = {
    configFile: false,
    mode: "sandbox",
    envFile: false,
    logLevel: "warn",
  };
  await build({
    ...config,
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(origin),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY":
        JSON.stringify("local-only"),
    },
    build: { outDir },
  });
  await pool.query(`insert into f3_demo.service_plans
    (id,asset,kind,owner_id,approved_by,anchor,months,lead,next_due)
    values ('P-111','OSC-04','Calibration','T1','M1',current_date+14,6,7,current_date+14);
    alter sequence f3_demo.plan_seq restart with 112;`);
  const server = await preview({
    ...config,
    build: { outDir },
    preview: { host, port, strictPort: true, cors: false },
    plugins: [
      {
        name: "temporary-lab",
        configurePreviewServer({ middlewares }) {
          middlewares.use("/rest/v1/rpc/f3_demo_api", async (req, res) => {
            if (
              req.method !== "POST" ||
              req.headers.origin !== origin ||
              req.headers.host !== host + ":" + port
            ) {
              res.writeHead(403).end();
              return;
            }
            res.setHeader("Content-Type", "application/json");
            try {
              let body = "";
              req.setEncoding("utf8");
              for await (const chunk of req) {
                body += chunk;
                if (body.length > 100000) throw Error("Request too large");
              }
              const { persona, action, payload } = JSON.parse(body);
              const result = await pool.query(
                "select public.f3_demo_api($1,$2,$3) as value",
                [persona, action, payload],
              );
              res.end(JSON.stringify(result.rows[0].value));
            } catch (e) {
              res.statusCode = 400;
              res.end(JSON.stringify({ message: e.message }));
            }
          });
        },
      },
    ],
  });
  const timer = setInterval(
    () => pool.query("select f3_demo.tick()").catch(console.error),
    15000,
  );
  console.log("Local test only", origin + "/?client=desktop#plans");
  await new Promise((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  clearInterval(timer);
  await server.close();
}
