export const ALLOWED_WEBSITE_SOURCES = new Set([
  "website",
  "youtube",
  "google_organic",
]);

export const MAX_BODY_BYTES = 16_384;
export const MAX_TEXT = 2_000;

export type LeadIntake = {
  full_name: string;
  email: string | null;
  phone: string | null;
  project_requirements: string | null;
  source: "website" | "youtube" | "google_organic";
  submission_id: string;
  campaign_source: string | null;
  campaign_name: string | null;
  campaign_id: string | null;
  landing_page: string | null;
  referrer_url: string | null;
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
  if (typeof value !== "string") {
    throw new IntakeValidationError(`invalid_${key}`);
  }
  const normalized = value.trim();
  if (normalized.length > max) {
    throw new IntakeValidationError(`invalid_${key}`);
  }
  return normalized || null;
}

function isUuidV1ToV5(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function safeReferrer(value: unknown): string | null {
  const raw = field(value, "referrer_url", 2048);
  if (!raw) return null;

  try {
    const url = new URL(raw);

    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new IntakeValidationError("invalid_referrer_url");
    }

    return `${url.origin}${url.pathname}`.slice(0, 2048);
  } catch (error) {
    if (error instanceof IntakeValidationError) throw error;
    throw new IntakeValidationError("invalid_referrer_url");
  }
}

export function validateLeadIntake(
  value: unknown,
  now = new Date(),
): LeadIntake {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new IntakeValidationError("invalid_json");
  }

  const input = value as Record<string, unknown>;
  const source = field(input.source, "source", 40);

  if (!source || !ALLOWED_WEBSITE_SOURCES.has(source)) {
    throw new IntakeValidationError("unsupported_source");
  }

  const submissionId = field(input.submission_id, "submission_id", 36);

  if (!submissionId || !isUuidV1ToV5(submissionId)) {
    throw new IntakeValidationError("invalid_submission_id");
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

  if (phone && !/^\+?[\d ()-]{6,40}$/.test(phone)) {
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
    project_requirements: field(
      input.project_requirements,
      "project_requirements",
      MAX_TEXT,
    ),
    source: source as LeadIntake["source"],
    submission_id: submissionId.toLowerCase(),
    campaign_source: campaign("campaign_source"),
    campaign_name: campaign("campaign_name"),
    campaign_id: campaign("campaign_id"),
    landing_page: campaign("landing_page", 2048),
    referrer_url: safeReferrer(input.referrer_url),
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
  const candidate = header?.split(",", 1)[0]?.trim();

  if (
    !candidate ||
    candidate.length > 64 ||
    /[\s\u0000-\u001f]/.test(candidate)
  ) {
    return null;
  }

  return candidate;
}
