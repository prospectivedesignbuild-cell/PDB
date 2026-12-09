// Public web intake only. Social-provider submissions require separately
// authorized and verified provider integrations; this endpoint rejects them.
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  IntakeValidationError,
  MAX_BODY_BYTES,
  normalizeClientIp,
  parseContentLength,
  validateLeadIntake,
} from "../_shared/lead-validation.ts";

function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function corsHeaders(origin: string, allowlist: Set<string>): HeadersInit {
  return allowlist.has(origin)
    ? {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "600",
      "vary": "Origin",
    }
    : {};
}

async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request: Request) => {
  try {
    const allowlist = new Set((Deno.env.get("CORS_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean));
    const origin = request.headers.get("origin") ?? "";
    const cors = corsHeaders(origin, allowlist);
    if (request.method === "OPTIONS") {
      return origin && allowlist.has(origin)
        ? new Response(null, { status: 204, headers: cors })
        : json({ error: "origin_not_allowed" }, 403);
    }
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
    if (!origin || !allowlist.has(origin)) return json({ error: "origin_not_allowed" }, 403);
    if (!(request.headers.get("content-type") ?? "").toLowerCase().split(";", 1)[0].trim().match(/^application\/json$/)) {
      return json({ error: "content_type_must_be_json" }, 415, cors);
    }
    const contentLength = parseContentLength(request.headers.get("content-length"));
    if (contentLength !== null && contentLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413, cors);

    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413, cors);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "invalid_json" }, 400, cors);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_json" }, 400, cors);
    const input = body as Record<string, unknown>;
    // Do not store honeypot submissions; return a generic success to avoid
    // teaching simple bots how to bypass the field.
    if (typeof input.company_website === "string" && input.company_website.trim()) return json({ ok: true }, 202, cors);

    let lead;
    try {
      lead = validateLeadIntake(body);
    } catch (error) {
      if (error instanceof IntakeValidationError) return json({ error: error.code }, 400, cors);
      throw error;
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const hmacSecret = Deno.env.get("RATE_LIMIT_HMAC_SECRET");
    if (!supabaseUrl || !serviceRoleKey || !hmacSecret || hmacSecret.length < 32) {
      console.error("lead_intake_server_not_configured");
      return json({ error: "temporarily_unavailable" }, 503, cors);
    }
    const clientIp = normalizeClientIp(request.headers.get("x-forwarded-for"));
    if (!clientIp) return json({ error: "temporarily_unavailable" }, 503, cors);

    const client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const keyHash = await hmacHex(hmacSecret, clientIp);
    const windowStart = new Date(Math.floor(Date.now() / 900_000) * 900_000).toISOString();
    const { data: withinLimit, error: limitError } = await client.rpc("consume_lead_intake_limit", {
      p_key_hash: keyHash,
      p_window_start: windowStart,
      p_limit: 10,
    });
    if (limitError) {
      console.error("lead_intake_rate_limit_unavailable", limitError.code);
      return json({ error: "temporarily_unavailable" }, 503, cors);
    }
    if (!withinLimit) return json({ error: "rate_limit_exceeded" }, 429, cors);

    const { data, error } = await client.from("leads").insert(lead).select("id").single();
    if (error || !data) {
      console.error("lead_intake_insert_failed", error?.code ?? "unknown");
      return json({ error: "lead_not_saved" }, 503, cors);
    }
    return json({ ok: true }, 201, cors);
  } catch (error) {
    // Avoid returning database/provider exception details or personal data.
    console.error("lead_intake_unexpected_error", error instanceof Error ? error.name : "unknown");
    return json({ error: "temporarily_unavailable" }, 503);
  }
});
