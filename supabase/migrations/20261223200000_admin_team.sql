-- Admin Team page: admins add or remove other admins and agents from the dashboard,
-- and set the support hours shown to users.

alter table public.platform_settings add column if not exists support_hours text;

-- The account that can never lose admin.
create or replace function public.is_protected_admin(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = p_id and lower(email) = 'princessnhyiraaddai@gmail.com');
$$;
revoke all on function public.is_protected_admin(uuid) from public, anon, authenticated;

-- Everyone on the team: admins and agents.
create or replace function public.admin_team()
returns table(user_id uuid, full_name text, email text, is_admin boolean, is_agent boolean, base text,
              two_step boolean, protected boolean, added_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
  select p.id, p.full_name, p.email, p.role = 'Admin', a.user_id is not null, a.base,
         exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified'),
         lower(p.email) = 'princessnhyiraaddai@gmail.com', a.added_at
  from public.profiles p
  left join public.eban_agents a on a.user_id = p.id
  where p.role = 'Admin' or a.user_id is not null
  order by (p.role = 'Admin') desc, p.full_name nulls last;
end $$;
revoke all on function public.admin_team() from public, anon;
grant execute on function public.admin_team() to authenticated;

-- Make someone an admin, or turn an admin back into a normal account. Never deletes anyone.
create or replace function public.admin_set_admin(p_email text, p_on boolean)
returns text language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  -- Changing who is an admin needs the authenticator code entered this session, not just a password.
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Enter your authenticator code first (Security page), then try again';
  end if;
  select * into v from public.profiles where lower(email) = lower(btrim(p_email)) for update;
  if not found then raise exception 'No EBAN account with that email. They need to sign up first'; end if;
  if p_on then
    if v.role = 'Admin' then return 'already'; end if;
    update public.profiles set role = 'Admin' where id = v.id;
    perform public.notify(v.id, 'made_admin', 'You are now an EBAN admin',
      'Set up your authenticator code to open the admin pages.', '/admin/security', null);
    return 'added';
  end if;
  if v.role <> 'Admin' then return 'already'; end if;
  if public.is_protected_admin(v.id) then raise exception 'This account is the main EBAN admin and cannot be removed'; end if;
  if v.id = auth.uid() then raise exception 'You cannot remove yourself'; end if;
  if (select count(*) from public.profiles where role = 'Admin') <= 1 then raise exception 'EBAN needs at least one admin'; end if;
  update public.profiles set role = 'Sender' where id = v.id;
  insert into public.sender_profiles (user_id, name) values (v.id, v.full_name) on conflict (user_id) do nothing;
  perform public.notify(v.id, 'removed_admin', 'Your admin access was removed',
    'Your EBAN account still works as a normal account.', '/sender/requests', null);
  return 'removed';
end $$;
revoke all on function public.admin_set_admin(text, boolean) from public, anon;
grant execute on function public.admin_set_admin(text, boolean) to authenticated;

-- Agent changes are recorded in the audit log too.
do $$ begin
  if to_regclass('public.eban_agents') is not null then
    drop trigger if exists audit_admin_change on public.eban_agents;
    create trigger audit_admin_change after insert or update or delete on public.eban_agents
      for each row execute function public.audit_admin_change();
  end if;
end $$;

-- Support hours shown on the "Your EBAN agent" bar.
create or replace function public.admin_set_support_hours(p_hours text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  update public.platform_settings set support_hours = left(nullif(btrim(coalesce(p_hours, '')), ''), 60) where id;
end $$;
revoke all on function public.admin_set_support_hours(text) from public, anon;
grant execute on function public.admin_set_support_hours(text) to authenticated;

create or replace function public.get_support_hours()
returns text language sql stable security definer set search_path = public as $$
  select support_hours from public.platform_settings where id;
$$;
revoke all on function public.get_support_hours() from public, anon;
grant execute on function public.get_support_hours() to authenticated;
