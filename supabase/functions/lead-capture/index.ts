import { createClient } from "npm:@supabase/supabase-js@2";
import { createLeadCaptureHandler } from "../_shared/lead-capture-handler.ts";

async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value),
  );

  return Array.from(
    new Uint8Array(signature),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

function getDatabaseClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !serviceKey) {
    throw new Error("server_not_configured");
  }

  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

const handler = createLeadCaptureHandler({
  getEnv: (name) => Deno.env.get(name),

  hmac: hmacHex,

  now: () => Date.now(),

  log: (event, detail) => {
    console.error(event, detail ?? "");
  },

  async consumeRateLimit(keyHash, windowStart, limit) {
    const db = getDatabaseClient();

    const { data, error } = await db.rpc(
      "consume_lead_intake_limit",
      {
        p_key_hash: keyHash,
        p_window_start: windowStart,
        p_limit: limit,
      },
    );

    if (error) {
      console.error("lead_intake_rate_limit_unavailable", error.code);
      throw new Error("rate_limit_unavailable");
    }

    return data === true;
  },

  async insertLead(lead) {
    const db = getDatabaseClient();

    // Public website submissions must always be recorded as website leads.
    // Acquisition attribution remains available in UTM and campaign fields.
    const payload = {
      ...lead,
      source: "website",
    };

    const { data, error } = await db.rpc(
      "capture_website_lead",
      {
        p_lead: payload,
      },
    );

    if (error) {
      console.error("lead_intake_rpc_failed", error.code);
      throw new Error("lead_capture_failed");
    }

    const result = Array.isArray(data) ? data[0] : data;

    if (
      !result ||
      typeof result.id !== "string" ||
      typeof result.duplicate !== "boolean"
    ) {
      throw new Error("invalid_lead_capture_response");
    }

    return {
      id: result.id,
      duplicate: result.duplicate,
    };
  },
});

Deno.serve(handler);
