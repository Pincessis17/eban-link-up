-- Waitlist for routes EBAN hasn't opened yet. Anyone (signed in or not) can join; only admins can read it.
create table if not exists public.route_waitlist (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  side text not null check (side in ('sending', 'traveling', 'both')),
  from_place text not null check (char_length(btrim(from_place)) between 2 and 80),
  to_place text not null check (char_length(btrim(to_place)) between 2 and 80),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  email text check (email is null or (char_length(email) <= 160 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text check (phone is null or char_length(phone) between 6 and 30),
  note text check (note is null or char_length(note) <= 500),
  user_id uuid references auth.users(id) on delete set null,
  constraint route_waitlist_contact check (email is not null or phone is not null)
);
alter table public.route_waitlist enable row level security;
revoke all on public.route_waitlist from anon, authenticated;
grant insert (side, from_place, to_place, name, email, phone, note, user_id) on public.route_waitlist to anon, authenticated;
grant select, delete on public.route_waitlist to authenticated;
drop policy if exists route_waitlist_join on public.route_waitlist;
create policy route_waitlist_join on public.route_waitlist for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
drop policy if exists route_waitlist_admin_read on public.route_waitlist;
create policy route_waitlist_admin_read on public.route_waitlist for select to authenticated using (public.is_admin());
drop policy if exists route_waitlist_admin_delete on public.route_waitlist;
create policy route_waitlist_admin_delete on public.route_waitlist for delete to authenticated using (public.is_admin());
create index if not exists route_waitlist_created_idx on public.route_waitlist (created_at desc);
