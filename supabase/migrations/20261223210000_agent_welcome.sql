-- When an admin adds or removes an agent, the person is told by notification and email,
-- and the app can send agents straight to their jobs.

-- Who-is-on-the-team changes are emailed (as well as payments, payouts and disputes).
create or replace function public.is_email_worthy(p_type text)
returns boolean language sql immutable as $$
  select p_type in ('check_approved', 'check_rejected', 'refunded', 'payout_sent', 'payout_failed', 'disputed', 'dispute_closed',
                    'agent_added', 'agent_removed', 'made_admin', 'removed_admin')
$$;

-- Team changes are about access to the account, so they are emailed even if someone switched everyday emails off.
create or replace function public.claim_email_batch(p_limit integer default 50)
returns table (id uuid, email text, full_name text, title text, message text, link text, type text)
language plpgsql security definer set search_path = public as $function$
begin
  update public.notifications n set email_sent_at = now()
  where n.email_sent_at is null and not public.is_email_worthy(n.type);

  return query
  with picked as (
    select n.id from public.notifications n
    where n.email_sent_at is null
      and public.is_email_worthy(n.type)
      and n.created_at > now() - interval '1 day'
    order by n.created_at
    limit p_limit
    for update skip locked
  ), marked as (
    update public.notifications n set email_sent_at = now()
    from picked where n.id = picked.id
    returning n.id, n.user_id, n.title, n.message, n.link, n.type
  )
  select m.id, p.email, p.full_name, m.title, m.message, m.link, m.type
  from marked m join public.profiles p on p.id = m.user_id
  where (p.email_notifications or m.type in ('agent_added', 'agent_removed', 'made_admin', 'removed_admin'))
    and p.email is not null
    and p.email !~* '@(example\.(com|org|net)|[^@]*\.invalid|[^@]*\.test|[^@]*\.example)$';
end;
$function$;
revoke all on function public.claim_email_batch(integer) from public, anon, authenticated;
grant execute on function public.claim_email_batch(integer) to service_role;

-- Add or remove an agent, and tell them.
create or replace function public.admin_set_agent(p_email text, p_base text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_old text; v_was boolean; v_base text := nullif(btrim(coalesce(p_base, '')), '');
begin
  if not public.is_admin() then raise exception 'Only admins can change agents'; end if;
  select id into v_id from public.profiles where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'No EBAN account with that email. They need to sign up first'; end if;
  select true, base into v_was, v_old from public.eban_agents where user_id = v_id;
  if p_on then
    insert into public.eban_agents (user_id, base) values (v_id, v_base)
    on conflict (user_id) do update set base = excluded.base;
    if v_was is null or v_old is distinct from v_base then
      perform public.notify(v_id, 'agent_added',
        case when v_was is null then 'You''re now an EBAN agent' else 'Your EBAN base changed' end || coalesce(' in ' || v_base, ''),
        'Open your agent jobs. Sign in with your usual EBAN account and you go straight to them. '
        || 'You check, seal and hand over parcels' || coalesce(' in ' || v_base, '') || '.',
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

-- Am I an agent (not counting admins), and where?
create or replace function public.my_agent_base()
returns table(is_agent boolean, base text)
language sql stable security definer set search_path = public as $$
  select true, base from public.eban_agents where user_id = auth.uid();
$$;
revoke all on function public.my_agent_base() from public, anon;
grant execute on function public.my_agent_base() to authenticated;
