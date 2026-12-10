-- Foundation for the PDB lead management system.
-- Apply with `supabase db push` only after reviewing in a non-production project.

create extension if not exists pgcrypto with schema extensions;

do $$ begin
  create type public.lead_source as enum (
    'facebook_ads',
    'instagram_ads',
    'instagram_organic',
    'facebook_organic',
    'linkedin',
    'youtube',
    'google_business_profile',
    'google_organic'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.lead_temperature as enum ('hot', 'warm', 'cold');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.lead_status as enum (
    'new', 'contacted', 'qualified', 'proposal', 'won', 'lost', 'do_not_contact'
  );
exception when duplicate_object then null;
end $$;

create table if not exists public.leads (
  id uuid primary key default extensions.gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  full_name text not null check (char_length(full_name) between 1 and 160),
  email text check (email is null or char_length(email) <= 320),
  phone text check (phone is null or char_length(phone) <= 40),
  project_requirements text check (project_requirements is null or char_length(project_requirements) <= 10000),
  source public.lead_source not null,
  campaign_source text check (campaign_source is null or char_length(campaign_source) <= 200),
  campaign_name text check (campaign_name is null or char_length(campaign_name) <= 200),
  campaign_id text check (campaign_id is null or char_length(campaign_id) <= 200),
  landing_page text check (landing_page is null or char_length(landing_page) <= 2048),
  utm_source text check (utm_source is null or char_length(utm_source) <= 200),
  utm_medium text check (utm_medium is null or char_length(utm_medium) <= 200),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) <= 200),
  utm_content text check (utm_content is null or char_length(utm_content) <= 200),
  utm_term text check (utm_term is null or char_length(utm_term) <= 200),
  platform_lead_id text check (platform_lead_id is null or char_length(platform_lead_id) <= 255),
  temperature public.lead_temperature not null default 'warm',
  status public.lead_status not null default 'new',
  qualified boolean not null default false,
  conversion_value numeric(12,2) check (conversion_value is null or conversion_value >= 0),
  converted_at timestamptz,
  consent_to_contact boolean not null default false,
  consent_recorded_at timestamptz,
  consent_text_version text check (consent_text_version is null or char_length(consent_text_version) <= 80),
  do_not_contact_at timestamptz,
  assigned_to uuid references auth.users(id) on delete set null,
  notes text check (notes is null or char_length(notes) <= 10000),
  constraint leads_contact_method_present check (email is not null or phone is not null),
  constraint leads_consent_timestamp check (consent_recorded_at is null or consent_to_contact),
  constraint leads_platform_id_unique unique (source, platform_lead_id)
);

create table if not exists public.customer_interactions (
  id uuid primary key default extensions.gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  channel text not null check (channel in ('website', 'facebook', 'instagram', 'linkedin', 'youtube', 'google_business_profile', 'whatsapp', 'phone', 'email', 'internal')),
  direction text not null check (direction in ('inbound', 'outbound', 'internal')),
  interaction_type text not null check (char_length(interaction_type) between 1 and 80),
  summary text check (summary is null or char_length(summary) <= 5000),
  external_event_id text check (external_event_id is null or char_length(external_event_id) <= 255),
  created_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb check (pg_column_size(metadata) <= 16384),
  constraint customer_interactions_event_unique unique (channel, external_event_id)
);

create table if not exists public.ad_spend_daily (
  id uuid primary key default extensions.gen_random_uuid(),
  report_date date not null,
  source public.lead_source not null,
  campaign_id text not null check (char_length(campaign_id) <= 200),
  campaign_name text,
  currency char(3) not null default 'INR',
  spend numeric(12,2) not null check (spend >= 0),
  impressions bigint check (impressions is null or impressions >= 0),
  clicks bigint check (clicks is null or clicks >= 0),
  imported_at timestamptz not null default now(),
  unique (report_date, source, campaign_id)
);

create table if not exists public.lead_intake_windows (
  key_hash text not null,
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (key_hash, window_start)
);

create index if not exists leads_created_at_idx on public.leads (created_at desc);
create index if not exists leads_source_created_idx on public.leads (source, created_at desc);
create index if not exists leads_status_temperature_idx on public.leads (status, temperature);
create index if not exists leads_campaign_idx on public.leads (campaign_id, created_at desc);
create index if not exists interactions_lead_occurred_idx on public.customer_interactions (lead_id, occurred_at desc);
create index if not exists ad_spend_date_source_idx on public.ad_spend_daily (report_date, source);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists leads_set_updated_at on public.leads;
create trigger leads_set_updated_at before update on public.leads
for each row execute function public.set_updated_at();

-- Dashboard access is restricted to users with an administrator role in trusted
-- app_metadata. Never grant this based on user-editable user_metadata.
create or replace function public.is_pdb_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'pdb_admin', false);
$$;

alter table public.leads enable row level security;
alter table public.customer_interactions enable row level security;
alter table public.ad_spend_daily enable row level security;
alter table public.lead_intake_windows enable row level security;

revoke all on public.leads, public.customer_interactions, public.ad_spend_daily, public.lead_intake_windows from anon, authenticated;
grant select, insert, update on public.leads to authenticated;
grant select, insert on public.customer_interactions to authenticated;
grant select on public.ad_spend_daily to authenticated;

drop policy if exists "PDB admins manage leads" on public.leads;
create policy "PDB admins manage leads" on public.leads
for all to authenticated using (public.is_pdb_admin()) with check (public.is_pdb_admin());

drop policy if exists "PDB admins manage interactions" on public.customer_interactions;
create policy "PDB admins manage interactions" on public.customer_interactions
for all to authenticated using (public.is_pdb_admin()) with check (public.is_pdb_admin());

drop policy if exists "PDB admins read spend" on public.ad_spend_daily;
create policy "PDB admins read spend" on public.ad_spend_daily
for select to authenticated using (public.is_pdb_admin());

-- Atomic fixed-window limiter called only by the Edge Function using its
-- server-only service role. It stores a keyed hash, never a raw IP address.
create or replace function public.consume_lead_intake_limit(
  p_key_hash text,
  p_window_start timestamptz,
  p_limit integer default 10
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_count integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not authorized';
  end if;
  if p_key_hash is null or length(p_key_hash) <> 64 or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid rate limit arguments';
  end if;
  insert into public.lead_intake_windows (key_hash, window_start, request_count)
  values (p_key_hash, p_window_start, 1)
  on conflict (key_hash, window_start)
  do update set request_count = public.lead_intake_windows.request_count + 1
  returning request_count into current_count;
  return current_count <= p_limit;
end;
$$;

revoke all on function public.consume_lead_intake_limit(text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.consume_lead_intake_limit(text, timestamptz, integer) to service_role;
revoke all on public.lead_intake_windows from public, anon, authenticated, service_role;

comment on table public.leads is 'Consent-aware lead records for authorized PDB channels; platform-specific access is added only after approval.';
comment on table public.customer_interactions is 'Minimal interaction audit trail; avoid storing full message bodies unless necessary and authorized.';
comment on table public.ad_spend_daily is 'Optional imported campaign spend; no ad spend or campaigns are initiated by this schema.';
