-- Add an auditable notes timeline without changing or removing the existing
-- leads.notes field. Access remains restricted by trusted Supabase app metadata.
create table if not exists public.lead_notes (
  id uuid primary key default extensions.gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  note text not null check (char_length(note) between 1 and 5000),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create index if not exists lead_notes_lead_created_idx on public.lead_notes (lead_id, created_at desc);
alter table public.lead_notes enable row level security;
revoke all on public.lead_notes from public, anon, authenticated;
grant select, insert on public.lead_notes to authenticated;

drop policy if exists "PDB admins manage lead notes" on public.lead_notes;
create policy "PDB admins manage lead notes" on public.lead_notes
for all to authenticated using (public.is_pdb_admin()) with check (public.is_pdb_admin());

-- Keep the role-check helper callable by authenticated sessions for RLS only.
revoke all on function public.is_pdb_admin() from public, anon;
grant execute on function public.is_pdb_admin() to authenticated;

comment on table public.lead_notes is 'Append-only CRM notes, visible only to authenticated users with app_metadata.role = pdb_admin.';
