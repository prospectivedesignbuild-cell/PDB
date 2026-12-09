import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { createLeadCaptureHandler, type IntakeDependencies } from "../functions/_shared/lead-capture-handler.ts";
import { MAX_BODY_BYTES, validateLeadIntake } from "../functions/_shared/lead-validation.ts";

const ALLOWED_ORIGIN = "https://pdb.example.invalid";
const DUMMY_IP = "203.0.113.42";
const validPayload = {
  full_name: "Demo Contact",
  email: "test@example.invalid",
  source: "google_organic",
  consent_to_contact: true,
};

function setup(overrides: Partial<IntakeDependencies> = {}) {
  let consumed = 0;
  let inserted = 0;
  const deps: IntakeDependencies = {
    getEnv(name) {
      return ({
        CORS_ORIGINS: ALLOWED_ORIGIN,
        SUPABASE_URL: "http://127.0.0.1:54321",
        SUPABASE_SERVICE_ROLE_KEY: "test-only-not-a-real-key",
        RATE_LIMIT_HMAC_SECRET: "test-secret-with-at-least-thirty-two-characters",
      } as Record<string, string>)[name];
    },
    async consumeRateLimit() { consumed++; return true; },
    async insertLead() { inserted++; return { id: "00000000-0000-4000-8000-000000000001" }; },
    async hmac(_secret, value) { return value === DUMMY_IP ? "a".repeat(64) : "b".repeat(64); },
    now: () => Date.parse("2026-01-02T03:04:05.000Z"),
    log: () => {},
    ...overrides,
  };
  return { handler: createLeadCaptureHandler(deps), stats: () => ({ consumed, inserted }) };
}

function post(body: string, headers: Record<string, string> = {}) {
  return new Request("http://localhost/functions/v1/lead-capture", {
    method: "POST",
    headers: { origin: ALLOWED_ORIGIN, "content-type": "application/json", "x-forwarded-for": DUMMY_IP, ...headers },
    body,
  });
}

Deno.test("allowed CORS origin receives headers and preflight succeeds", async () => {
  const { handler } = setup();
  const response = await handler(new Request("http://localhost/functions/v1/lead-capture", { method: "OPTIONS", headers: { origin: ALLOWED_ORIGIN } }));
  assertEquals(response.status, 204);
  assertEquals(response.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
});

Deno.test("denied CORS origin is rejected without echoing origin", async () => {
  const { handler } = setup();
  const response = await handler(post(JSON.stringify(validPayload), { origin: "https://attacker.example.invalid" }));
  assertEquals(response.status, 403);
  assertEquals(response.headers.get("access-control-allow-origin"), null);
});

Deno.test("invalid JSON and oversized body are rejected before database use", async () => {
  const setupResult = setup();
  assertEquals((await setupResult.handler(post("{"))).status, 400);
  const large = JSON.stringify({ ...validPayload, project_requirements: "x".repeat(MAX_BODY_BYTES) });
  assertEquals((await setupResult.handler(post(large))).status, 413);
  assertEquals(setupResult.stats(), { consumed: 0, inserted: 0 });
});

Deno.test("honeypot returns generic success without rate limit or database call", async () => {
  const result = setup();
  const response = await result.handler(post(JSON.stringify({ ...validPayload, company_website: "filled-by-bot" })));
  assertEquals(response.status, 202);
  assertEquals(result.stats(), { consumed: 0, inserted: 0 });
});

Deno.test("invalid source and missing contact are rejected", async () => {
  const result = setup();
  assertEquals((await result.handler(post(JSON.stringify({ ...validPayload, source: "facebook_ads" })))).status, 400);
  assertEquals((await result.handler(post(JSON.stringify({ full_name: "Demo", source: "youtube", consent_to_contact: true })))).status, 400);
  assertEquals(result.stats(), { consumed: 0, inserted: 0 });
});

Deno.test("valid email and phone submissions reach persistence", async () => {
  const result = setup();
  const emailResponse = await result.handler(post(JSON.stringify(validPayload)));
  const phoneResponse = await result.handler(post(JSON.stringify({ full_name: "Demo Phone", phone: "+1 202 555 0100", source: "youtube", consent_to_contact: true })));
  assertEquals(emailResponse.status, 201);
  assertEquals(phoneResponse.status, 201);
  assertEquals(result.stats(), { consumed: 2, inserted: 2 });
});

Deno.test("rate limit rejects request without inserting", async () => {
  const result = setup({ async consumeRateLimit() { return false; } });
  const response = await result.handler(post(JSON.stringify(validPayload)));
  assertEquals(response.status, 429);
  assertEquals(result.stats(), { consumed: 0, inserted: 0 });
});

Deno.test("rate-limit and database failures fail closed without leaking details", async () => {
  const rateResult = setup({ async consumeRateLimit() { throw new Error("private database details"); } });
  const rateResponse = await rateResult.handler(post(JSON.stringify(validPayload)));
  assertEquals(rateResponse.status, 503);
  assertStringIncludes(await rateResponse.text(), "temporarily_unavailable");
  const dbResult = setup({ async insertLead() { throw new Error("private database details"); } });
  const dbResponse = await dbResult.handler(post(JSON.stringify(validPayload)));
  assertEquals(dbResponse.status, 503);
  assertStringIncludes(await dbResponse.text(), "temporarily_unavailable");
});

Deno.test("lead validation accepts dummy email or phone and records consent", () => {
  const email = validateLeadIntake(validPayload, new Date("2026-01-02T03:04:05.000Z"));
  const phone = validateLeadIntake({ full_name: "Demo", phone: "123456", source: "youtube", consent_to_contact: true });
  assertEquals(email.email, "test@example.invalid");
  assertEquals(email.consent_recorded_at, "2026-01-02T03:04:05.000Z");
  assertEquals(phone.phone, "123456");
});
