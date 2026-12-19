-- 18. Travelers confirm their payout reached them ("Yes, I got it" / "Not yet").
alter table public.payouts
  add column if not exists received_confirmed_at timestamptz,
  add column if not exists not_received_at timestamptz;

create or replace function public.confirm_payout_received(p_payout_id uuid, p_received boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payout public.payouts;
begin
  select po.* into v_payout
  from public.payouts po
  join public.traveller_profiles tp on tp.id = po.traveller_id
  where po.id = p_payout_id and tp.user_id = auth.uid();

  if not found then
    raise exception 'We couldn''t find this payout';
  end if;
  if v_payout.status <> 'paid' then
    raise exception 'EBAN hasn''t sent this payout yet';
  end if;
  if v_payout.received_confirmed_at is not null then
    return;
  end if;

  if p_received then
    update public.payouts set received_confirmed_at = now() where id = p_payout_id;
  else
    update public.payouts set not_received_at = now() where id = p_payout_id;
    perform public.notify_admins(
      'payout_not_received',
      'Traveler says payout not received',
      'A traveler says the ' || to_char(v_payout.amount, 'FM999990.00') || ' USD payout hasn''t reached them. Check the transfer.',
      '/admin/payouts',
      v_payout.request_id
    );
  end if;
end;
$$;

revoke all on function public.confirm_payout_received(uuid, boolean) from public, anon;
grant execute on function public.confirm_payout_received(uuid, boolean) to authenticated;
