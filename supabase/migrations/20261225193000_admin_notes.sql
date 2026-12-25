-- Admin notes: lists (like a small spreadsheet) and docs, only admins can see or change them.
create table if not exists public.admin_notes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('sheet', 'doc')),
  title text not null default 'Untitled' check (char_length(title) <= 120),
  content jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.admin_notes enable row level security;
drop policy if exists admin_notes_all on public.admin_notes;
create policy admin_notes_all on public.admin_notes for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.admin_notes from anon;

insert into public.admin_notes (kind, title, content, created_by)
select 'sheet', 'Potential travelers',
  '{"columns": ["Name", "Phone / WhatsApp", "Flying on", "Status", "Notes"], "rows": [["", "", "", "To contact", ""]]}'::jsonb,
  (select id from public.profiles where role = 'Admin' order by created_at limit 1)
where not exists (select 1 from public.admin_notes);
insert into public.admin_notes (kind, title, content, created_by)
select 'doc', 'My plans', '{"text": ""}'::jsonb,
  (select id from public.profiles where role = 'Admin' order by created_at limit 1)
where not exists (select 1 from public.admin_notes where kind = 'doc');
