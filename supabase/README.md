# PDB lead-management backend foundation

This folder adds a Supabase schema and an **undeployed** website lead-intake Edge Function. It does not change the GitHub Pages website and does not connect to Meta, LinkedIn, WhatsApp, or Google Business Profile yet. Platform webhooks must be implemented separately after manual account authorization and provider review.

## Architecture

- GitHub Pages remains the public static site.
- Supabase PostgreSQL stores leads, customer interaction records, optional daily campaign spend, and pseudonymous rate-limit counters.
- Supabase Auth is the dashboard identity provider. Dashboard access requires trusted `app_metadata.role = "pdb_admin"`; do not set authorization in user-editable `user_metadata`.
- The Edge Function accepts only `youtube` and `google_organic` website enquiry sources. Social lead-source categories exist in the database, but the public endpoint cannot create those leads. Future provider-specific webhook handlers must verify the provider's signed request and retrieve data only through its official API.
- Lead qualification defaults to Warm and is editable by an authorized admin. No automated personal profiling is performed.
- No advertising spend or campaign actions are implemented.

## Manual setup required (nothing here creates accounts or deploys)

1. Create a Supabase project in an account you control. Review its region, backups, access policies, and costs before selecting a plan; this repository does not activate a paid plan.
2. Install the Supabase CLI and link a **development/staging** project. Apply the migration there only after reviewing it: `supabase link --project-ref <your-project-ref>` then `supabase db push`.
3. Set Edge Function secrets in the Supabase project secret manager, not in git: `CORS_ORIGINS` (comma-separated exact origins), and `RATE_LIMIT_HMAC_SECRET` (random secret of at least 32 characters). Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Never put the service-role key in the browser or a public `.env` file.
4. Add the Edge Function URL only to a future website integration after the endpoint is deployed and reviewed. Do not edit the existing website in this phase.
5. Create or invite dashboard operators using Supabase Auth. A trusted administrator must set `app_metadata.role` to `pdb_admin` through a secure server-side admin process or Supabase's trusted admin tooling. Never allow users to self-assign this role.
6. Configure password recovery, MFA where available, account offboarding, retention, privacy notice/consent copy, and a process for deletion and opt-out requests.

## Lead intake payload (future client)

POST JSON to the function with `full_name`, at least one of `email`/`phone`, `source` (`youtube` or `google_organic`), optional project requirements and UTMs, and an explicit `consent_to_contact` boolean. Set the browser `Origin` allowlist narrowly. Client-supplied source and UTMs are attribution hints, not proof of ad delivery. The endpoint uses a 10-request/15-minute per-IP HMAC-keyed limiter; confirm the hosting proxy's `x-forwarded-for` behavior before production use.

## Validation / test commands

Run in a disposable local Supabase stack and Deno environment (not run from this repository environment):

```sh
supabase start
supabase db reset
supabase functions serve lead-capture --env-file .env.local
 deno check supabase/functions/lead-capture/index.ts
```

Then use a test client to verify: allowed-origin OPTIONS/POST, denied origin, invalid JSON, oversized payload, honeypot no-op, invalid source, missing contact, valid email/phone, rate-limit cutoff, and DB failure response. Test RLS with a normal authenticated user and a `pdb_admin` app-metadata user; only the latter should access CRM tables. Do not use production credentials or real personal data for tests.

## Important gaps before production

- The Edge Function is source code only and has not been deployed or tested here.
- Public website intake needs bot/abuse monitoring and confirmation of trustworthy proxy IP headers; do not claim CORS is authentication.
- Meta lead retrieval, Meta messaging, WhatsApp Business Platform, LinkedIn Lead Sync, Google Business Profile APIs, dashboard UI, and spend import are not included in this first backend commit. Each requires separate implementation and, where applicable, account authorization, app review, credentials and policy review.
- Verify exact vendor free-tier limits and current platform/API permissions at implementation time. The schema alone does not grant any platform access.
