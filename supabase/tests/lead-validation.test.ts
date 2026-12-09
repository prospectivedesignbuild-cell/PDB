import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  IntakeValidationError,
  MAX_BODY_BYTES,
  normalizeClientIp,
  parseContentLength,
  validateLeadIntake,
} from "../functions/_shared/lead-validation.ts";

Deno.test("accepts a consented organic website lead and normalizes email", () => {
  const result = validateLeadIntake({
    full_name: "Demo Contact",
    email: " TEST@example.invalid ",
    source: "google_organic",
    consent_to_contact: true,
    utm_campaign: "spring-test",
  }, new Date("2026-01-02T03:04:05.000Z"));
  assertEquals(result.email, "test@example.invalid");
  assertEquals(result.source, "google_organic");
  assertEquals(result.consent_recorded_at, "2026-01-02T03:04:05.000Z");
});

Deno.test("requires valid contact details and explicit consent", () => {
  assertThrows(() => validateLeadIntake({ full_name: "Demo", source: "youtube", consent_to_contact: true }), IntakeValidationError);
  assertThrows(() => validateLeadIntake({ full_name: "Demo", phone: "123456", source: "youtube" }), IntakeValidationError);
  assertThrows(() => validateLeadIntake({ full_name: "Demo", email: "not-email", source: "youtube", consent_to_contact: true }), IntakeValidationError);
});

Deno.test("does not allow public callers to forge social-platform sources", () => {
  for (const source of ["facebook_ads", "instagram_ads", "instagram_organic", "facebook_organic", "linkedin", "google_business_profile"]) {
    assertThrows(() => validateLeadIntake({ full_name: "Demo", phone: "123456", source, consent_to_contact: true }), IntakeValidationError);
  }
});

Deno.test("rejects malformed or oversized fields and non-object payloads", () => {
  assertThrows(() => validateLeadIntake(null), IntakeValidationError);
  assertThrows(() => validateLeadIntake({ full_name: "x".repeat(161), phone: "123456", source: "youtube", consent_to_contact: true }), IntakeValidationError);
  assertThrows(() => validateLeadIntake({ full_name: "Demo", phone: "123456", source: "youtube", consent_to_contact: true, project_requirements: "x".repeat(2_001) }), IntakeValidationError);
  assertEquals(parseContentLength(String(MAX_BODY_BYTES + 1)), MAX_BODY_BYTES + 1);
  assertEquals(parseContentLength("bad"), Number.POSITIVE_INFINITY);
});

Deno.test("uses a validated gateway address instead of a shared unknown bucket", () => {
  assertEquals(normalizeClientIp("203.0.113.10, 10.0.0.2"), "203.0.113.10");
  assertEquals(normalizeClientIp(null), null);
  assertEquals(normalizeClientIp("not a valid address"), null);
});
