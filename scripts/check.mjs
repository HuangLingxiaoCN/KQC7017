// Public smoke check. Never uses an assessor account.
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import assert from "node:assert/strict";
const cfg = parseEnv(readFileSync(".env.production", "utf8"));
const target = "https://huanglingxiaocn.github.io/KQC7017/";
const request = async (url, extra = {}) =>
  fetch(url, { ...extra, signal: AbortSignal.timeout(15000) });
const res = await request(target);
assert.equal(res.status, 200);
const html = await res.text();
assert(html.includes("Labwork"));
const script = html.match(/<script[^>]*src="([^"]+)"/)?.[1];
assert(script);
assert.equal((await request(new URL(script, target))).status, 200);
const api = await request(cfg.VITE_SUPABASE_URL + "/rest/v1/rpc/f3_api", {
  method: "POST",
  headers: {
    apikey: cfg.VITE_SUPABASE_PUBLISHABLE_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ action: "dashboard" }),
});
assert(
  [401, 403].includes(api.status),
  "Expected anonymous access to be denied. Got " + api.status,
);
console.log(
  "Site and bundle available. Anonymous cloud read rejected:",
  api.status,
);
