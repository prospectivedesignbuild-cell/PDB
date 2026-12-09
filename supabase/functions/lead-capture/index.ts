// Public web intake only. Social-provider submissions require separately
// authorized and verified provider integrations; this endpoint rejects them.
import { createClient } from "npm:@supabase/supabase-js@2";
import { createLeadCaptureHandler } from "../_shared/lead-capture-handler.ts";

async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const handler = createLeadCaptureHandler({
  getEnv: (name) => Deno.env.get(name),
  hmac: hmacHex,
  now: () => Date.now(),
  log: (event, detail) => console.error(event, detail ?? ""),
  async consumeRateLimit(keyHash, windowStart, limit) {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("server_not_configured");
    const db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await db.rpc("consume_lead_intake_limit", { p_key_hash: keyHash, p_window_start: windowStart, p_limit: limit });
    if (error) { console.error("lead_intake_rate_limit_unavailable", error.code); throw new Error("rate_limit_unavailable"); }
    return data === true;
  },
  async insertLead(lead) {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("server_not_configured");
    const db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await db.from("leads").insert(lead).select("id").single();
    if (error) { console.error("lead_intake_insert_failed", error.code); throw new Error("lead_insert_failed"); }
    return data ? { id: data.id as string } : null;
  },
});

Deno.serve(handler);
