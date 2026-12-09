# Prospective Design And Build Lead Management System (Development Setup)

This guide applies to the development integration branch. Existing public website pages, branding, SEO, contact forms, CNAME, sitemap, robots.txt, and WhatsApp links are not changed. Nothing here deploys to production.

For complete local-only Windows setup, test commands, database/RLS checks and optional endpoint exercise, see [`LOCAL-VERIFICATION-WINDOWS.md`](./LOCAL-VERIFICATION-WINDOWS.md).

## Included capabilities

- Supabase migrations for lead records, campaign/UTM attribution, consent, notes, interactions, ad-spend imports and atomic rate-limit counters.
- Public lead-capture handler accepts only `youtube` and `google_organic`; social lead categories are defined but no provider webhook currently accepts their data.
- Static private dashboard at `admin/index.html`: sign in/out, lead totals by status and temperature, source/date filters, search by name/phone/email, lead details, note history, status/temperature updates, and campaign/UTM grouping.
- Database access is guarded by RLS and trusted JWT `app_metadata.role = "pdb_admin"`. User-editable `user_metadata` cannot grant access.
- Optional email and WhatsApp modules are separate. They require provider credentials; the WhatsApp module checks recorded consent and do-not-contact status before sending an approved template.
- Separate Meta, LinkedIn and other webhook placeholders return HTTP 501 and store nothing until verification and provider permissions are actually implemented.

## Local checks

Use only a disposable local Supabase environment. Never link to or reset a hosted project for these checks. Full Windows commands are in the verification guide. Core automated checks:

```powershell
deno test --allow-env --allow-net supabase/tests/lead-validation.test.ts
deno check supabase/functions/lead-capture/index.ts
deno check supabase/functions/email-notification/index.ts
deno check supabase/functions/whatsapp-notification/index.ts
deno check supabase/functions/meta-webhook/index.ts
deno check supabase/functions/linkedin-webhook/index.ts
deno check supabase/functions/other-webhook/index.ts
supabase start
supabase db reset
supabase test db
```

These are instructions, not a claim that the checks have been executed. All automated test fixtures use fictitious `.invalid` emails and reserved documentation IPs.

## Development-project setup and later deployment

For a hosted **development-only** project, follow Supabase's official project setup and CLI documentation. Do not run `supabase link`, `supabase db push`, or `supabase functions deploy` during local verification. Obtain real project credentials only from an authorized owner when a separate approved integration phase begins. Never expose a service-role key in the browser or commit credentials.

External requirements remain: secure trusted admin-user provisioning; approved consent/privacy wording; optional verified email sender/provider credentials; optional WhatsApp Business account, approved template, phone number ID, token and permissions; and platform-specific Meta/LinkedIn/Google developer app authorization and webhook validation. No external provider is connected by these files.
