-- Fix: the base check only allowed lowercase 'accra'/'mauritius', but the app (and the agent screens,
-- notifications and "I'm here" alerts) use 'Accra' and 'Mauritius'. Adding an agent failed.
update public.eban_agents set base = initcap(base) where base is not null;
alter table public.eban_agents drop constraint if exists eban_agents_base_check;
alter table public.eban_agents add constraint eban_agents_base_check check (base is null or base in ('Accra', 'Mauritius'));

create or replace function public.admin_set_agent(p_email text, p_base text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_old text; v_was boolean;
  v_base text := case lower(btrim(coalesce(p_base, ''))) when 'accra' then 'Accra' when 'mauritius' then 'Mauritius' else null end;
begin
  if not public.is_admin() then raise exception 'Only admins can change agents'; end if;
  select id into v_id from public.profiles where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'No EBAN account with that email. They need to sign up first'; end if;
  if p_on and v_base is null then raise exception 'Choose Accra or Mauritius'; end if;
  select true, base into v_was, v_old from public.eban_agents where user_id = v_id;
  if p_on then
    insert into public.eban_agents (user_id, base) values (v_id, v_base)
    on conflict (user_id) do update set base = excluded.base;
    if v_was is null or v_old is distinct from v_base then
      perform public.notify(v_id, 'agent_added',
        case when v_was is null then 'You''re now an EBAN agent' else 'Your EBAN base changed' end || ' in ' || v_base,
        'Open your agent jobs. Sign in with your usual EBAN account and you go straight to them. '
        || 'You check, seal and hand over parcels in ' || v_base || '.',
        '/agent', null);
    end if;
  else
    delete from public.eban_agents where user_id = v_id;
    if v_was then
      perform public.notify(v_id, 'agent_removed', 'You''re no longer an EBAN agent',
        'Your EBAN account still works as normal. Thank you for your help.', '/sender/requests', null);
    end if;
  end if;
end $$;
revoke all on function public.admin_set_agent(text, text, boolean) from public, anon;
grant execute on function public.admin_set_agent(text, text, boolean) to authenticated;
