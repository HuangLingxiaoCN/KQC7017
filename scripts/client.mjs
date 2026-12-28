import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import { parseEnv } from "node:util";
const config = parseEnv(
  fs.readFileSync(
    fs.existsSync(".env.production.local")
      ? ".env.production.local"
      : ".env.production",
    "utf8",
  ),
);
export const accounts = JSON.parse(fs.readFileSync(".local/access.json"));
export async function login(id) {
  const client = createClient(
    config.VITE_SUPABASE_URL,
    config.VITE_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await client.auth.signInWithPassword(accounts[id]);
  if (error) throw Error(error.message);
  return async (action = "dashboard", payload = {}) => {
    const { data, error } = await client.rpc("f3_api", { action, payload });
    if (error) throw Error(error.message);
    return data;
  };
}
