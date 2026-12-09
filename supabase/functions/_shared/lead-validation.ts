// Validation shared by the public intake handler and Deno unit tests.
export const ALLOWED_WEBSITE_SOURCES = new Set(["youtube", "google_organic"]);
export const MAX_BODY_BYTES = 16_384;
export const MAX_TEXT = 2_000;

export type LeadIntake = {
  full_name: string;
  email: string | null;
  phone: string | null;
  project_requirements: string | null;
  source: "youtube" | "google_organic";
  campaign_source: string | null;
  campaign_name: string | null;
  landing_page: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  consent_to_contact: true;
  consent_recorded_at: string;
  consent_text_version: string | null;
};

export class IntakeValidationError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "IntakeValidationError";
  }
}

function field(value: unknown, key: string, max: number): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new IntakeValidationError(`invalid_${key}`);
  const normalized = value.trim();
  if (normalized.length > max) throw new IntakeValidationError(`invalid_${key}`);
  return normalized || null;
}

export function validateLeadIntake(value: unknown, now = new Date()): LeadIntake {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new IntakeValidationError("invalid_json");
  }
  const input = value as Record<string, unknown>;
  const source = field(input.source, "source", 40);
  if (!source || !ALLOWED_WEBSITE_SOURCES.has(source)) {
    throw new IntakeValidationError("unsupported_source");
  }
  const fullName = field(input.full_name, "full_name", 160);
  const email = field(input.email, "email", 320)?.toLowerCase() ?? null;
  const phone = field(input.phone, "phone", 40);
  if (!fullName || (!email && !phone)) {
    throw new IntakeValidationError("name_and_contact_required");
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new IntakeValidationError("invalid_email");
  }
  if (phone && !/^[+\d][\d ()-]{5,39}$/.test(phone)) {
    throw new IntakeValidationError("invalid_phone");
  }
  if (input.consent_to_contact !== true) {
    throw new IntakeValidationError("consent_required");
  }

  const campaign = (key: string, max = 200) => field(input[key], key, max);
  return {
    full_name: fullName,
    email,
    phone,
    project_requirements: field(input.project_requirements, "project_requirements", MAX_TEXT),
    source: source as LeadIntake["source"],
    campaign_source: campaign("campaign_source"),
    campaign_name: campaign("campaign_name"),
    landing_page: campaign("landing_page", 2_048),
    utm_source: campaign("utm_source"),
    utm_medium: campaign("utm_medium"),
    utm_campaign: campaign("utm_campaign"),
    utm_content: campaign("utm_content"),
    utm_term: campaign("utm_term"),
    consent_to_contact: true,
    consent_recorded_at: now.toISOString(),
    consent_text_version: campaign("consent_text_version", 80),
  };
}

export function parseContentLength(value: string | null): number | null {
  if (value === null) return null;
  if (!/^\d+$/.test(value)) return Number.POSITIVE_INFINITY;
  return Number(value);
}

export function normalizeClientIp(header: string | null): string | null {
  // Supabase's trusted gateway must overwrite X-Forwarded-For. Fail closed if
  // the request does not contain a plausible first address; never share a
  // single "unknown" rate-limit bucket across all visitors.
  const candidate = header?.split(",", 1)[0]?.trim();
  if (!candidate || candidate.length > 64 || /[\s\u0000-\u001f]/.test(candidate)) return null;
  return candidate;
}
