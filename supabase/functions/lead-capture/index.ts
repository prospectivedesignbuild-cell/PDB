// Public website lead intake foundation. This function is not deployed by this change.
// Social-platform leads must be accepted only by separately verified provider webhooks.
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_SOURCES = new Set(["youtube", "google_organic"]);
const MAX_BODY_BYTES = 16_384;
const MAX_TEXT = 10_000;

function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function trimField(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function validEmail(value: string | null): boolean {
  return value === null || (value.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
}

async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function corsHeaders(origin: string, allowlist: Set<string>): HeadersInit {
  if (!allowlist.has(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "vary": "Origin",
  };
}

Deno.serve(async (request: Request) => {
  const origins = (Deno.env.get("CORS_ORIGINS") ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  const allowlist = new Set(origins);
  const origin = request.headers.get("origin") ?? "";
  const cors = corsHeaders(origin, allowlist);

  if (request.method === "OPTIONS") {
    return origin && allowlist.has(origin) ? new Response(null, { status: 204, headers: cors }) : json({ error: "origin_not_allowed" }, 403);
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
  if (!origin || !allowlist.has(origin)) return json({ error: "origin_not_allowed" }, 403);
  if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return json({ error: "content_type_must_be_json" }, 415, cors);
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413, cors);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413, cors);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid body");
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json" }, 400, cors);
  }

  // Silent honeypot: return success without persisting bot submissions.
  if (trimField(body.company_website, 300)) return json({ ok: true }, 202, cors);

  const source = trimField(body.source, 40);
  if (!source || !ALLOWED_SOURCES.has(source)) return json({ error: "unsupported_source" }, 400, cors);

  const fullName = trimField(body.full_name, 160);
  const email = trimField(body.email, 320);
  const phone = trimField(body.phone, 40);
  const requirements = trimField(body.project_requirements, MAX_TEXT);
  if (!fullName || (!email && !phone) || !validEmail(email)) {
    return json({ error: "name_and_valid_contact_required" }, 400, cors);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const hmacSecret = Deno.env.get("RATE_LIMIT_HMAC_SECRET");
  if (!supabaseUrl || !serviceRoleKey || !hmacSecret || hmacSecret.length < 32) {
    return json({ error: "server_not_configured" }, 503, cors);
  }

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // The trusted proxy must overwrite this header; never trust a client-supplied
  // X-Forwarded-For chain. Supabase Edge Runtime provides this value.
  const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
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

  const optional = (key: string, max = 200) => trimField(body[key], max);
  const { data, error } = await client.from("leads").insert({
    full_name: fullName,
    email,
    phone,
    project_requirements: requirements,
    source,
    campaign_source: optional("campaign_source"),
    campaign_name: optional("campaign_name"),
    landing_page: optional("landing_page", 2048),
    utm_source: optional("utm_source"),
    utm_medium: optional("utm_medium"),
    utm_campaign: optional("utm_campaign"),
    utm_content: optional("utm_content"),
    utm_term: optional("utm_term"),
    consent_to_contact: body.consent_to_contact === true,
    consent_recorded_at: body.consent_to_contact === true ? new Date().toISOString() : null,
    consent_text_version: body.consent_to_contact === true ? optional("consent_text_version", 80) : null,
  }).select("id").single();

  if (error || !data) {
    console.error("lead_intake_insert_failed", error?.code ?? "unknown");
    return json({ error: "lead_not_saved" }, 503, cors);
  }
  return json({ ok: true, lead_id: data.id }, 201, cors);
});
