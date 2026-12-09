-- Run with `supabase test db` against the disposable local stack only.
-- pgTAP exercises RLS using synthetic JWT claims and no customer records.

begin;

select plan(10);

insert into public.leads (id, full_name, phone, source)
values (
  '00000000-0000-4000-8000-000000000101',
  'RLS Dummy Lead',
  '123456',
  'youtube'
);

-- Anonymous access
set local role anon;

select is(
  (select count(*)::integer from public.leads),
  0,
  'anonymous users cannot read leads'
);

select throws_ok(
  $$select count(*) from public.email_outbox$$,
  '42501',
  null,
  'anonymous users cannot read email outbox'
);

-- Authenticated user without trusted admin claim
set local role authenticated;

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000201","role":"authenticated","app_metadata":{},"user_metadata":{"role":"pdb_admin"}}',
  true
);

select is(
  (select count(*)::integer from public.leads),
  0,
  'user_metadata role does not grant CRM access'
);

select throws_ok(
  $$insert into public.leads (full_name, phone, source)
    values ('Forbidden Dummy', '123456', 'youtube')$$,
  '42501',
  null,
  'non-admin insert is rejected by grants'
);

select throws_ok(
  $$select count(*) from public.email_outbox$$,
  '42501',
  null,
  'authenticated non-admin users cannot read email outbox'
);

select throws_ok(
  $$select * from public.capture_website_lead('{}'::jsonb)$$,
  '42501',
  null,
  'authenticated users cannot execute website lead capture RPC'
);

-- Trusted admin claim
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000202","role":"authenticated","app_metadata":{"role":"pdb_admin"},"user_metadata":{}}',
  true
);

select is(
  (select count(*)::integer from public.leads),
  1,
  'trusted pdb_admin app_metadata can read leads'
);

select lives_ok(
  $$insert into public.lead_notes (lead_id, note)
    values ('00000000-0000-4000-8000-000000000101', 'Dummy admin note')$$,
  'trusted pdb_admin can add notes'
);

select is(
  (select count(*)::integer from public.lead_notes),
  1,
  'trusted pdb_admin can read notes'
);

select is(
  public.is_pdb_admin(),
  true,
  'admin helper verifies trusted app_metadata'
);

select * from finish();

rollback;
