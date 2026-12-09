import {
  IntakeValidationError,
  MAX_BODY_BYTES,
  normalizeClientIp,
  parseContentLength,
  validateLeadIntake,
  type LeadIntake,
} from "./lead-validation.ts";

export type IntakeDependencies = {
  getEnv(name: string): string | undefined;
  consumeRateLimit(key: string, windowStart: string, limit: number): Promise<boolean>;
  insertLead(lead: LeadIntake): Promise<{ id: string; duplicate: boolean } | null>;
  hmac(secret: string, value: string): Promise<string>;
  now(): number;
  log(event: string, detail?: string): void;
};

function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...headers,
    },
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

async function readBounded(request: Request): Promise<string | null> {
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      total += value.byteLength;

      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new IntakeValidationError("invalid_json");
  }
}

export function createLeadCaptureHandler(deps: IntakeDependencies) {
  return async (request: Request): Promise<Response> => {
    try {
      const allowlist = new Set(
        (deps.getEnv("CORS_ORIGINS") ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );

      const origin = request.headers.get("origin") ?? "";
      const cors = corsHeaders(origin, allowlist);

      if (request.method === "OPTIONS") {
        return origin && allowlist.has(origin)
          ? new Response(null, { status: 204, headers: cors })
          : json({ error: "origin_not_allowed" }, 403);
      }

      if (request.method !== "POST") {
        return json({ error: "method_not_allowed" }, 405, cors);
      }

      if (!origin || !allowlist.has(origin)) {
        return json({ error: "origin_not_allowed" }, 403);
      }

      const contentType = (request.headers.get("content-type") ?? "")
        .toLowerCase()
        .split(";", 1)[0]
        .trim();

      if (contentType !== "application/json") {
        return json({ error: "content_type_must_be_json" }, 415, cors);
      }

      const length = parseContentLength(request.headers.get("content-length"));

      if (length !== null && length > MAX_BODY_BYTES) {
        return json({ error: "payload_too_large" }, 413, cors);
      }

      let raw: string | null;

      try {
        raw = await readBounded(request);
      } catch {
        return json({ error: "invalid_json" }, 400, cors);
      }

      if (raw === null) {
        return json({ error: "payload_too_large" }, 413, cors);
      }

      let body: unknown;

      try {
        body = JSON.parse(raw);
      } catch {
        return json({ error: "invalid_json" }, 400, cors);
      }

      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return json({ error: "invalid_json" }, 400, cors);
      }

      const input = body as Record<string, unknown>;

      if (
        typeof input.company_website === "string" &&
        input.company_website.trim()
      ) {
        return json({ ok: true }, 202, cors);
      }

      let lead: LeadIntake;

      try {
        lead = validateLeadIntake(body);
      } catch (error) {
        if (error instanceof IntakeValidationError) {
          return json({ error: error.code }, 400, cors);
        }
        throw error;
      }

      const url = deps.getEnv("SUPABASE_URL");
      const serviceKey = deps.getEnv("SUPABASE_SERVICE_ROLE_KEY");
      const hmacSecret = deps.getEnv("RATE_LIMIT_HMAC_SECRET");

      if (!url || !serviceKey || !hmacSecret || hmacSecret.length < 32) {
        return json({ error: "temporarily_unavailable" }, 503, cors);
      }

      const clientIp = normalizeClientIp(
        request.headers.get("x-forwarded-for"),
      );

      if (!clientIp) {
        return json({ error: "temporarily_unavailable" }, 503, cors);
      }

      const keyHash = await deps.hmac(hmacSecret, clientIp);

      const windowStart = new Date(
        Math.floor(deps.now() / 900_000) * 900_000,
      ).toISOString();

      if (!await deps.consumeRateLimit(keyHash, windowStart, 10)) {
        return json({ error: "rate_limit_exceeded" }, 429, cors);
      }

      const saved = await deps.insertLead(lead);

      if (!saved) {
        return json({ error: "lead_not_saved" }, 503, cors);
      }

      return json(
        {
          ok: true,
          duplicate: saved.duplicate,
        },
        saved.duplicate ? 200 : 201,
        cors,
      );
    } catch (error) {
      deps.log(
        "lead_intake_unexpected_error",
        error instanceof Error ? error.name : "unknown",
      );

      return json({ error: "temporarily_unavailable" }, 503);
    }
  };
}
