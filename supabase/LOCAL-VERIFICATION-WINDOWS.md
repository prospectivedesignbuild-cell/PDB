# Complete Local Verification Guide (Windows)

Everything in this guide is for a **disposable local Supabase stack** and uses fictional test values only. It does not deploy functions, link a hosted Supabase project, modify the public website or touch production. Do not run `supabase link`, `supabase db push`, or any `functions deploy` command for these checks.

## Branding review correction

The product name in new CRM-facing text is **Prospective Design And Build**. This implementation keeps the existing public website pages and branding unchanged.

## Install prerequisites on Windows 10/11

Open PowerShell (non-administrator is sufficient for most installs) and install Deno and Docker Desktop using Windows Package Manager:

```powershell
winget install --id DenoLand.Deno --exact
winget install --id Docker.DockerDesktop --exact
```

Restart PowerShell. Launch Docker Desktop and wait until it reports the engine is running. Confirm:

```powershell
deno --version
docker version
```

Install Scoop if it is not already available using the official Scoop installation instructions (https://scoop.sh/), then install Supabase CLI:

```powershell
scoop bucket add supabase https://github.com/supabase/scoop-bucket.git
scoop install supabase
supabase --version
```

Alternatively, follow the current official Supabase CLI Windows instructions if your organization does not allow Scoop. Do not install the CLI via a globally installed npm package; Supabase CLI is distributed through supported package managers/releases.

## Get to the correct branch

Use an existing clone. Verify the branch before editing/checking:

```powershell
git status --short --branch
git switch docs/social-lead-generation-integration
git status --short --branch
git branch --show-current
```

The final command must print `docs/social-lead-generation-integration`. Do not switch to or modify `main` for this task.

## Run the validation unit and endpoint tests (no Supabase account needed)

From the repository root:

```powershell
deno test --allow-env --allow-net supabase/tests/lead-validation.test.ts
```

The endpoint tests invoke the request handler with test-only in-memory rate-limit and insert dependencies. They use `.invalid` domains, reserved documentation IPs, and fake credentials; no network calls or personal data are used.

## Start a disposable local Supabase stack

From the repository root, ensure Docker Desktop is running, then:

```powershell
supabase start
supabase status
```

This is a local stack only. Do not use `supabase link`. Reset the disposable database and apply repository migrations:

```powershell
supabase db reset
```

This destroys data in the local Supabase database and recreates it from migrations. Do not run against any shared/hosted project.

## Validate all Edge Function sources

```powershell
deno check supabase/functions/lead-capture/index.ts
deno check supabase/functions/email-notification/index.ts
deno check supabase/functions/whatsapp-notification/index.ts
deno check supabase/functions/meta-webhook/index.ts
deno check supabase/functions/linkedin-webhook/index.ts
deno check supabase/functions/other-webhook/index.ts
```

## Run database RLS tests

```powershell
supabase test db
```

The pgTAP test inserts only a synthetic row inside a transaction and rolls it back. It checks anonymous denial, denial despite a forged user-metadata role, and read/notes access for a JWT with trusted app metadata. It tests against the local stack only.

## Formatting and lint checks

```powershell
deno fmt --check admin/app.js supabase/functions supabase/tests
 deno lint supabase/functions supabase/tests
```

If Deno formatter reports HTML/CSS/Markdown files it does not support, inspect those files with your preferred HTML/CSS/Markdown linter; no linter dependencies are added to the public site. (Remove the leading space before `deno lint` if copying into a shell that treats it specially.)

## Local endpoint integration tests against Supabase (optional)

The deterministic handler tests above cover allowed/denied CORS, invalid JSON, oversized bodies, honeypot, invalid source, missing contact, valid email/phone, rate-limit rejection, limiter failure and DB insert failure. To manually exercise the running local function runtime, serve the function with dummy environment values in one PowerShell window:

```powershell
$env:CORS_ORIGINS = 'http://localhost:3000'
$env:RATE_LIMIT_HMAC_SECRET = 'local-test-only-secret-0123456789-abcdef'
$env:SUPABASE_URL = 'http://127.0.0.1:54321'
# Retrieve local service_role only from `supabase status`; do not use hosted credentials.
# Set $env:SUPABASE_SERVICE_ROLE_KEY to the local stack key shown by that command.
supabase functions serve lead-capture --no-verify-jwt
```

Do not commit the local key or put it in a browser. In a second PowerShell window, send synthetic requests. The JSON file body can use the fictional test values below; add `content-length` automatically by Invoke-RestMethod:

```powershell
$body = @{ full_name='Demo Contact'; email='test@example.invalid'; source='google_organic'; submission_id='00000000-0000-4000-8000-000000000001'; consent_to_contact=$true } | ConvertTo-Json
Invoke-WebRequest -Method Post -Uri 'http://127.0.0.1:54321/functions/v1/lead-capture' -Headers @{ Origin='http://localhost:3000'; 'X-Forwarded-For'='203.0.113.42' } -ContentType 'application/json' -Body $body
```

For database-failure coverage, use the automated injected-dependency test; do not corrupt or alter the database to simulate a failure. Stop the serving process with Ctrl+C and stop the disposable local stack when finished:

```powershell
supabase stop
```

## Admin dashboard / RLS manual browser check

The SQL test proves policy behavior with synthetic JWT claims. A full browser sign-in additionally needs local Auth users. Create test users only in the local stack using Supabase Studio at the local URL reported by `supabase status`, then assign `app_metadata.role = pdb_admin` to one test account through local trusted admin tooling. Create a second ordinary authenticated user. Open `admin/index.html` via a local static server, configure the local API URL and local anon key from `supabase status`, and verify login/logout, lead table, search/source/date filters, details, note insert, status and temperature update. Use only a dummy lead and dummy accounts. No browser automation is configured in this repository; record this manual check separately.

## Suggested all-check sequence

Run in PowerShell from repository root:

```powershell
deno fmt --check admin/app.js supabase/functions supabase/tests
deno lint supabase/functions supabase/tests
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

Run the browser exercise and optional local function HTTP test afterward. Save terminal output for every command. This repository change does not claim that any command has been run or passed.
