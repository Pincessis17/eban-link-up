-- Admin Overview: the numbers, stages and "needs attention" list on one call, plus the sidebar badges.
create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_month timestamptz := date_trunc('month', now());
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select jsonb_build_object(
    'money_held', coalesce((select sum(amount) from public.payments where status in ('paid', 'held')), 0),
    'held_count', (select count(*) from public.payments where status in ('paid', 'held')),
    'payments_to_confirm', (select count(*) from public.payments where status = 'pending'),
    'payments_to_confirm_amount', coalesce((select sum(amount) from public.payments where status = 'pending'), 0),
    'payouts_to_send', (select count(*) from public.payouts where status in ('pending', 'processing', 'failed')),
    'payouts_to_send_amount', coalesce((select sum(amount) from public.payouts where status in ('pending', 'processing', 'failed')), 0),
    'payouts_travelers', (select count(distinct traveller_id) from public.payouts where status in ('pending', 'processing', 'failed')),
    'id_checks_waiting', (select count(distinct user_id) from (
        select user_id from public.id_documents where status = 'pending'
        union select user_id from public.identity_checks where status = 'pending') x),
    'id_checks_oldest', (select min(created_at) from (
        select created_at from public.id_documents where status = 'pending'
        union all select created_at from public.identity_checks where status = 'pending') y),
    'open_disputes', (select count(*) from public.disputes where status in ('open', 'under_review')),
    'stages', jsonb_build_object(
      'waiting', (select count(*) from public.delivery_requests where status in ('submitted', 'matched')),
      'unpaid', (select count(*) from public.delivery_requests where status = 'accepted_by_traveller'),
      'no_dropoff', (select count(*) from public.parcel_checks where status = 'awaiting_dropoff' and dropoff_at is null),
      'to_check', (select count(*) from public.parcel_checks where status = 'awaiting_dropoff' and dropoff_at is not null),
      'sealed', (select count(*) from public.parcel_checks where status = 'checked'),
      'in_flight', (select count(*) from public.parcel_checks where status = 'with_traveler'),
      'at_mru', (select count(*) from public.parcel_checks where status = 'at_arrivals'),
      'collected_week', (select count(*) from public.parcel_checks where status = 'collected' and collected_at > now() - interval '7 days')),
    'month', jsonb_build_object(
      'delivered', (select count(*) from public.parcel_checks where collected_at >= v_month),
      'sent', coalesce((select sum(amount) from public.payments where status in ('paid', 'held', 'released') and created_at >= v_month), 0),
      'to_travelers', coalesce((select sum(amount) from public.payouts where status = 'paid' and created_at >= v_month), 0),
      'eban', coalesce((select sum(coalesce(service_fee, 0) + coalesce(handling_fee, 0)) from public.payments where status in ('paid', 'held', 'released') and created_at >= v_month), 0)),
    'attention', coalesce((select jsonb_agg(a order by a->>'at') from (
        select jsonb_build_object('id', r.id, 'title', coalesce(r.item_type, 'Parcel') || ' · ' || r.weight_kg || ' kg',
          'sub', 'Paid · no drop-off time yet (Accra)', 'action', 'Set time', 'tone', 'gold', 'link', '/agent/parcels/' || r.id, 'at', c.created_at) a
        from public.parcel_checks c join public.delivery_requests r on r.id = c.request_id
        where c.status = 'awaiting_dropoff' and c.dropoff_at is null
        union all
        select jsonb_build_object('id', r.id, 'title', coalesce(r.item_type, 'Parcel') || ' · ' || r.weight_kg || ' kg',
          'sub', 'At EBAN Mauritius · pick-up time not set', 'action', 'Set pick-up', 'tone', 'gold', 'link', '/agent/parcels/' || r.id, 'at', c.arrival_at)
        from public.parcel_checks c join public.delivery_requests r on r.id = c.request_id
        where c.status = 'at_arrivals' and c.pickup_at is null
        union all
        select jsonb_build_object('id', r.id, 'title', coalesce(r.item_type, 'Parcel') || ' · ' || r.weight_kg || ' kg',
          'sub', 'Recipient code locked after 5 tries', 'action', 'Unlock', 'tone', 'red', 'link', '/agent/parcels/' || r.id, 'at', h.updated_at)
        from public.request_handover h join public.delivery_requests r on r.id = h.request_id
        join public.parcel_checks c on c.request_id = r.id
        where coalesce(h.code_attempts, 0) >= 5 and c.status = 'at_arrivals'
        union all
        select jsonb_build_object('id', r.id, 'title', coalesce(r.item_type, 'Parcel') || ' · ' || r.weight_kg || ' kg',
          'sub', 'Receipt sent · check the money arrived', 'action', 'Confirm', 'tone', 'gold', 'link', '/admin/payments', 'at', p.created_at)
        from public.payments p join public.delivery_requests r on r.id = p.request_id where p.status = 'pending'
        union all
        select jsonb_build_object('id', r.id, 'title', coalesce(r.item_type, 'Parcel') || ' · ' || r.weight_kg || ' kg',
          'sub', d.reason, 'action', 'Decide', 'tone', 'red', 'link', '/admin/disputes', 'at', d.created_at)
        from public.disputes d join public.delivery_requests r on r.id = d.request_id where d.status in ('open', 'under_review')
        limit 8) s), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;

-- Just the sidebar badges (cheap, called on every admin page).
create or replace function public.admin_badges()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.is_admin() then null else jsonb_build_object(
    'payments', (select count(*) from public.payments where status = 'pending'),
    'payouts', (select count(*) from public.payouts where status in ('pending', 'processing', 'failed')),
    'id_checks', (select count(distinct user_id) from (
        select user_id from public.id_documents where status = 'pending'
        union select user_id from public.identity_checks where status = 'pending') x),
    'disputes', (select count(*) from public.disputes where status in ('open', 'under_review'))) end
$$;
revoke all on function public.admin_badges() from public, anon;
grant execute on function public.admin_badges() to authenticated;
