import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const config = parseEnv(readFileSync(".env.production", "utf8"));
const cloud = createClient(
  config.VITE_SUPABASE_URL,
  config.VITE_SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
export function demo(persona) {
  if (!/^Q?(M[12]|T[12]|FX)$/.test(persona))
    throw Error("Use the validation lab");
  return async (action = "dashboard", payload = {}) => {
    if (!persona.startsWith("Q") && action !== "dashboard")
      throw Error("Validation writes only");
    const { data, error } = await cloud.rpc("f3_demo_api", {
      persona,
      action,
      payload,
    });
    if (error) throw Error(error.message);
    return data;
  };
}
