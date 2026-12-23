-- Admin Parcels (AD2): every request, from booking to pick-up, with who hands it over and what's next.
create or replace function public.admin_parcels()
returns table(id uuid, created_at timestamptz, item_type text, weight_kg numeric, status text, check_status text,
  sender_name text, dropoff_name text, collector_name text, traveler_name text, departure_date date,
  dropoff_at timestamptz, pickup_at timestamptz, collect_at timestamptz, seal_number text, matched_at timestamptz,
  origin_city text, destination_city text, code_locked boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
  select r.id, r.created_at, r.item_type, r.weight_kg, r.status, c.status,
         nullif(p.full_name, ''),
         case when h.dropoff_by = 'other' then h.dropoff_name end,
         case when h.pickup_by = 'other' then h.recipient_name end,
         tp.name, t.departure_date, c.dropoff_at, c.pickup_at, c.collect_at, c.seal_number, r.matched_at,
         r.origin_city, r.destination_city, coalesce(h.code_attempts, 0) >= 5
  from public.delivery_requests r
  left join public.profiles p on p.id = r.sender_id
  left join public.request_handover h on h.request_id = r.id
  left join public.parcel_checks c on c.request_id = r.id
  left join public.traveller_profiles tp on tp.id = r.matched_traveller_id
  left join public.trips t on t.id = r.trip_id
  order by r.created_at desc
  limit 500;
end $$;
revoke all on function public.admin_parcels() from public, anon;
grant execute on function public.admin_parcels() to authenticated;
