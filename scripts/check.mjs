// Sign in only with the public example accounts. Never change work records.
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
const rpc = (name, params) =>
  request(cfg.VITE_SUPABASE_URL + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {
      apikey: cfg.VITE_SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
  });
const accounts = readFileSync("README.md", "utf8")
  .split(/\r?\n/)
  .filter((line) => /^\| (Manager|Technician) \|/.test(line))
  .map((line) =>
    line
      .split("|")
      .slice(1, -1)
      .map((x) => x.trim()),
  );
assert.equal(accounts.length, 4);
for (const [title, name, email_input, password_input] of accounts) {
  const required_role = title.toLowerCase();
  const auth = await rpc("f3_sign_in", {
    email_input,
    password_input,
    required_role,
  });
  assert.equal(auth.status, 200, "Sign-in endpoint unavailable");
  const { session: session_key } = await auth.json();
  assert(session_key, "Demo sign-in failed for " + name);
  const query = (action, events_view = false) =>
    rpc("f3_session_api", { action, session_key, events_view });
  try {
    const response = await query("dashboard");
    assert.equal(response.status, 200);
    const state = await response.json();
    assert.equal(state.user.name, name);
    assert.equal(state.user.role, required_role);
    if (required_role === "technician") {
      assert(state.orders.every((order) => order.technician === state.user.id));
      const forbidden = await query("dashboard", true);
      assert([401, 403].includes(forbidden.status));
    } else {
      const events = await query("dashboard", true);
      assert.equal(events.status, 200);
      assert.equal((await events.json()).operator, name);
    }
    console.log("PASS", name, required_role);
  } finally {
    assert.equal((await query("sign_out")).status, 200);
  }
  const revoked = await query("dashboard");
  assert(
    !revoked.ok && (await revoked.json()).code === "28000",
    "Session remained usable",
  );
}
for (const [name, params] of [
  ["f3_api", {}],
  ["f3_demo_api", { persona: "M1" }],
]) {
  const response = await rpc(name, { ...params, action: "dashboard" });
  assert(
    [401, 403, 404].includes(response.status),
    name + " unexpectedly allowed anonymous reads",
  );
  console.log("PASS anonymous access denied", name, response.status);
}
