-- The agent customers reach at each end. Admins set the name and number on the Team page.
create table if not exists public.eban_agent_contacts (
  id text primary key check (id in ('Accra', 'Mauritius')),
  name text check (name is null or char_length(btrim(name)) between 1 and 40),
  phone text check (phone is null or phone ~ '^\+[0-9][0-9 ]{7,19}$'),
  updated_at timestamptz not null default now()
);
insert into public.eban_agent_contacts (id, name, phone) values
  ('Accra', 'Kwame', null),
  ('Mauritius', 'Princess', '+230 5844 0472')
on conflict (id) do nothing;

alter table public.eban_agent_contacts enable row level security;
revoke all on public.eban_agent_contacts from anon, authenticated;
grant select on public.eban_agent_contacts to authenticated;
grant update (name, phone, updated_at) on public.eban_agent_contacts to authenticated;
drop policy if exists eban_agent_contacts_admin_read on public.eban_agent_contacts;
create policy eban_agent_contacts_admin_read on public.eban_agent_contacts for select to authenticated using (public.is_admin());
drop policy if exists eban_agent_contacts_admin_update on public.eban_agent_contacts;
create policy eban_agent_contacts_admin_update on public.eban_agent_contacts for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop trigger if exists audit_admin_change on public.eban_agent_contacts;
create trigger audit_admin_change after insert or update or delete on public.eban_agent_contacts for each row execute function public.audit_admin_change();

-- The agent for one parcel right now: Accra until the traveler has it, Mauritius after.
-- Only the parcel's sender, its traveler and EBAN agents get an answer.
create or replace function public.eban_agent_for(p_request uuid)
returns table (base text, name text, phone text)
language sql stable security definer set search_path to 'public'
as $$
  select a.id, a.name, a.phone
  from public.eban_agent_contacts a
  where (public.is_request_participant(p_request) or public.is_agent())
    and a.id = case when exists (select 1 from public.parcel_checks c where c.request_id = p_request
                                 and c.status in ('with_traveler', 'at_arrivals', 'collected', 'seal_problem'))
                    then 'Mauritius' else 'Accra' end;
$$;
revoke all on function public.eban_agent_for(uuid) from public, anon;
grant execute on function public.eban_agent_for(uuid) to authenticated;
