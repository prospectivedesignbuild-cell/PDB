# PDB Lead Management System (Development Setup)

This repository adds a private, RLS-protected CRM and public website intake foundation for Prospective Design & Build. Work is intentionally isolated to the development integration branch. Existing public website pages, branding, SEO, contact forms, CNAME, sitemap, robots.txt, and WhatsApp links are not changed. Nothing in this setup deploys to production.

## What is included

- Supabase migrations for lead records, campaign/UTM attribution, consent, notes, interactions, ad-spend imports and atomic rate-limit counters.
- Public lead-capture Edge Function, restricted to `youtube` and `google_organic` sources. Facebook/Instagram Ads, Facebook/Instagram Organic, LinkedIn and Google Business Profile sources are represented in the database, but no provider webhook currently accepts their data.
- Static private dashboard at `admin/index.html`: sign in/out, totals by status and temperature, source/date filters, search by name/phone/email, lead details, note history, status/temperature updates, and campaign/UTM grouping.
- Dashboard access enforced by Postgres RLS requiring a trusted `app_metadata.role = "pdb_admin"`. The dashboard is not an authorization boundary by itself; RLS is.
- Separate, optional email (Resend-compatible) and WhatsApp Business API notification functions. WhatsApp sends an approved template only after consent and do-not-contact checks. They remain unconfigured until secrets and provider permissions are supplied.
- Separate dormant Meta, LinkedIn and other webhook routes. Each returns HTTP 501 and stores nothing until provider-specific verification, permissions and authorization are implemented. They are scaffolds, not claimed integrations.

## Non-technical setup guide (development only)

### 1. Create a Supabase development project

1. Sign in to Supabase using an account controlled by your organization and create a **new development/staging project**. Give it a name of your choice and select a region/plan after reviewing privacy, backup and billing requirements. Do not reuse a production project for testing.
2. Save the project URL and public anon/publishable key from the project's API settings. These are needed by the dashboard. Never share, commit or enter a service-role key in the dashboard.
3. Keep test data fictional. Do not use real customer personal information until privacy notices, consent, access, retention and deletion procedures have been approved.

### 2. Install tools and link only the development project

Install Git and the Supabase CLI using the official instructions for your computer. In a terminal opened at the repository directory, run:

```sh
supabase login
supabase link --project-ref <development-project-ref>
```

Replace the bracketed value with the project reference shown in your Supabase project URL/settings. Confirm the linked project in the CLI before applying anything. Do **not** link the production project.

### 3. Apply database migrations

Review the SQL files in `supabase/migrations/`, then apply them to the linked development project:

```sh
supabase db push
```

For local disposable testing, install Docker, then run `supabase start` and `supabase db reset`. Never reset a shared or production database.

### 4. Configure Edge Function secrets

Copy `supabase/.env.example` to `supabase/.env.local` for local testing only. The `.gitignore` excludes local env files. Generate a random secret of at least 32 characters for `RATE_LIMIT_HMAC_SECRET`. Configure function secrets in the Supabase dashboard's Edge Function secrets area (or CLI secret management), not in committed files:

- Required for `lead-capture`: `CORS_ORIGINS` (exact comma-separated origins), `RATE_LIMIT_HMAC_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (Supabase injects the last two in hosted functions).
- Required for admin notification functions: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- Optional email: `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM`, `EMAIL_TO`.
- Optional WhatsApp: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_VERSION`, `WHATSAPP_TEMPLATE_NAME`, and optionally `WHATSAPP_TEMPLATE_LANGUAGE`.

Do not invent values; obtain credentials from the appropriate account owner/provider. Do not place service-role tokens, email provider keys or WhatsApp tokens in HTML, JavaScript, GitHub Pages settings, or a public environment file.

### 5. Create the first admin user securely

1. In Supabase Auth, create or invite an operator account using a real organizational email and a strong unique password. Require MFA if enabled for your project.
2. A trusted project owner must assign `app_metadata.role` to exactly `pdb_admin` using a secure server-side admin process or Supabase's trusted user administration tooling. Never use `user_metadata` for permissions and never provide a public self-registration/admin-role endpoint.
3. Verify that a normal authenticated test user and anonymous user cannot read CRM tables. Only the trusted admin should pass RLS. Remove access promptly when an operator leaves.

### 6. Open the dashboard and connect the static site later

Open `admin/index.html` on a local static server or the separately reviewed GitHub Pages development preview. Enter only the development project URL and public anon/publishable key. Sign in as the provisioned admin. The dashboard keeps these public settings and the short-lived login session in the browser's session storage. This page is not linked from the public website and is marked `noindex`.

The existing website is intentionally **not connected**. Before connecting any contact form, decide which existing forms are in scope, preserve current behavior, update privacy/consent text with business/legal approval, add the deployed function URL to the client integration, and test using fictional submissions on development first. Ensure the hosting gateway overwrites `X-Forwarded-For`; the intake limiter fails closed if no plausible address is provided. CORS is not authentication or spam protection by itself.

### 7. Deploy functions only when explicitly ready

These commands deploy only to the project currently linked in the CLI. Confirm it is your development project first and configure all required secrets. Do not run these commands against production as part of this task.

```sh
supabase functions deploy lead-capture
supabase functions deploy email-notification
supabase functions deploy whatsapp-notification
```

Webhook scaffolds return 501. Do not register them with a provider. Before enabling a provider, implement its exact signature/challenge verification, replay protection, least-privilege scopes, consent/legal review, and deduplication, then run an authorized sandbox test. No Meta, LinkedIn, Google, or YouTube integration is active now.

### 8. Run checks and tests

Install Deno and Supabase CLI, then run:

```sh
deno test supabase/tests/lead-validation.test.ts
deno check supabase/functions/lead-capture/index.ts
deno check supabase/functions/email-notification/index.ts
deno check supabase/functions/whatsapp-notification/index.ts
supabase start
supabase db reset
```

`supabase db reset` is for the disposable local stack only. Verify RLS with a normal user and admin user after migrations. Exercise the dashboard's login, logout, filters, note insert and status update using fictional data. Tests were not executed as part of the repository-writing session unless reported separately in its completion summary.

## Data sources and statuses

The database enum supports `facebook_ads`, `instagram_ads`, `instagram_organic`, `facebook_organic`, `linkedin`, `youtube`, `google_business_profile`, and `google_organic`. Dashboard statuses include New, Contacted, Qualified, Won, Lost (and Do Not Contact); temperatures are Hot, Warm and Cold. The website intake handler only accepts YouTube and Google Organic and requires explicit contact consent. Client-provided campaign/UTM values are attribution hints, not proof of ad delivery. Campaign metrics count leads and won leads; no ad spend or ROI is claimed without verified spend imports.

## Security and external requirements

- RLS is the security boundary. Policies read only trusted JWT `app_metadata.role = 'pdb_admin'`; user-editable metadata is not trusted. Do not bypass RLS with browser-held service credentials.
- The service-role key is used only server-side in Edge Functions; dashboard requests use the public key plus signed user access token.
- Lead intake limits are an atomic database fixed-window counter (10 accepted attempts per 15 minutes per HMAC-pseudonymized gateway IP). Rate-limit database failures fail closed. Verify proxy header behavior and add monitoring/abuse controls before public use.
- Email and WhatsApp modules require provider credentials; the notification functions require an authenticated PDB admin. Email sends a notification with a dashboard reference, not lead PII. WhatsApp requires recorded contact consent and a configured approved template.
- Still required externally: a Supabase project and owner permissions; secure admin provisioning; approved consent/privacy wording; optional Resend account/API key and sender verification; optional Meta Business/WhatsApp account, approved template, phone number ID, access token and scopes; optional Meta/LinkedIn/Google developer app approval, webhook authorization/signing details and lead-access scopes; and legal/privacy review.
- No production credentials are included, no external platform account has been connected, and nothing was deployed to production.
