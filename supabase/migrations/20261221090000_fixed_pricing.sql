-- 19. Fixed pricing for Accra -> Mauritius: traveler pay by weight band, EBAN fee, handling for EBAN-checked parcels.
--     All numbers live in platform_settings so the admin Fees page can change them.

alter table public.platform_settings
  add column if not exists pricing jsonb not null default '{
    "traveler": {"first_kg": 15, "bands": [
      {"upto": 3, "per_kg": 10}, {"upto": 5, "per_kg": 8}, {"upto": 10, "per_kg": 7}, {"upto": 23, "per_kg": 5}]},
    "handling": [{"upto": 5, "fee": 7}, {"upto": 8, "fee": 9}, {"upto": 10, "fee": 9.5}, {"upto": 15, "fee": 12}, {"upto": 23, "fee": 20}],
    "max_kg": 23}'::jsonb,
  add column if not exists route jsonb default '{"origin_country": "Ghana", "origin_city": "Accra", "destination_country": "Mauritius", "destination_city": "Port Louis"}'::jsonb,
  add column if not exists allow_price_changes boolean not null default false;

alter table public.delivery_requests
  add column if not exists handling_fee numeric not null default 0,
  add column if not exists handover_mode text not null default 'direct';
alter table public.delivery_requests drop constraint if exists delivery_requests_handover_mode_check;
alter table public.delivery_requests add constraint delivery_requests_handover_mode_check check (handover_mode in ('direct', 'eban_checked'));
-- Existing parcels stay direct; new ones are EBAN-checked unless the sender picks direct.
alter table public.delivery_requests alter column handover_mode set default 'eban_checked';

alter table public.trips add column if not exists eban_checked_only boolean not null default true;
alter table public.payments add column if not exists handling_fee numeric not null default 0;

-- What the traveler gets for a parcel of p_weight kg (bands are cumulative, like tax bands).
create or replace function public.traveler_pay_for(p_weight numeric)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  b jsonb; v numeric; prev numeric := 1; band jsonb; w numeric := coalesce(p_weight, 0);
begin
  if w <= 0 then return 0; end if;
  select pricing into b from public.platform_settings where id;
  v := coalesce((b->'traveler'->>'first_kg')::numeric, 0);
  for band in select * from jsonb_array_elements(coalesce(b->'traveler'->'bands', '[]'::jsonb)) loop
    exit when w <= prev;
    v := v + (least(w, (band->>'upto')::numeric) - prev) * (band->>'per_kg')::numeric;
    prev := (band->>'upto')::numeric;
  end loop;
  return round(v, 2);
end $$;

-- EBAN's handling for an EBAN-checked parcel (getting it to the traveler).
create or replace function public.handling_fee_for(p_weight numeric)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare b jsonb; band jsonb; last numeric := 0;
begin
  if coalesce(p_weight, 0) <= 0 then return 0; end if;
  select pricing into b from public.platform_settings where id;
  for band in select * from jsonb_array_elements(coalesce(b->'handling', '[]'::jsonb)) loop
    last := (band->>'fee')::numeric;
    if p_weight <= (band->>'upto')::numeric then return last; end if;
  end loop;
  return last;
end $$;

create or replace function public.quote_parcel(p_weight numeric, p_eban_checked boolean default true)
returns table(traveler_pay numeric, eban_fee numeric, handling numeric, total numeric)
language sql stable security definer set search_path = public as $$
  with t as (select public.traveler_pay_for(p_weight) as pay)
  select t.pay, public.service_fee_for(t.pay),
         case when p_eban_checked then public.handling_fee_for(p_weight) else 0 end,
         t.pay + public.service_fee_for(t.pay) + case when p_eban_checked then public.handling_fee_for(p_weight) else 0 end
  from t;
$$;

-- Keeps each parcel's price in step with the table until it's paid. Runs after guard_request_update (name order).
create or replace function public.price_parcel()
returns trigger language plpgsql security definer set search_path = public as $$
declare s public.platform_settings%rowtype; v_max numeric;
begin
  select * into s from public.platform_settings where id;
  v_max := coalesce((s.pricing->>'max_kg')::numeric, 1000);
  if (tg_op = 'INSERT' or new.weight_kg is distinct from old.weight_kg) and coalesce(new.weight_kg, 0) > v_max then
    raise exception 'EBAN takes parcels up to % kg', v_max;
  end if;
  if new.status in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit', 'delivered', 'completed', 'disputed', 'cancelled') then
    return new;
  end if;
  if tg_op = 'UPDATE' and exists (select 1 from public.payments where request_id = new.id) then
    return new;
  end if;
  if not s.allow_price_changes or new.agreed_price is null then
    new.agreed_price := public.traveler_pay_for(new.weight_kg);
  end if;
  new.handling_fee := case when new.handover_mode = 'eban_checked' then public.handling_fee_for(new.weight_kg) else 0 end;
  return new;
end $$;
drop trigger if exists price_parcel on public.delivery_requests;
create trigger price_parcel before insert or update on public.delivery_requests
  for each row execute function public.price_parcel();

-- New trips and parcels must be on the route EBAN runs (existing ones are left alone).
create or replace function public.guard_route()
returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  select route into r from public.platform_settings where id;
  if r is null then return new; end if;
  if lower(trim(coalesce(new.origin_country, ''))) <> lower(r->>'origin_country')
     or lower(trim(coalesce(new.origin_city, ''))) <> lower(r->>'origin_city')
     or lower(trim(coalesce(new.destination_country, ''))) <> lower(r->>'destination_country') then
    raise exception 'EBAN only runs % → % for now', r->>'origin_city', r->>'destination_country';
  end if;
  return new;
end $$;
drop trigger if exists guard_route on public.trips;
create trigger guard_route before insert on public.trips for each row execute function public.guard_route();
drop trigger if exists guard_route on public.delivery_requests;
create trigger guard_route before insert on public.delivery_requests for each row execute function public.guard_route();

-- Booking a trip: price comes from the table; EBAN-checked unless the sender picks direct.
drop function if exists public.book_trip(uuid, text, text, numeric, numeric, text[]);
create or replace function public.book_trip(p_trip_id uuid, p_item_type text, p_item_description text, p_weight_kg numeric,
  p_item_value numeric, p_flags text[] default '{}'::text[], p_handover_mode text default 'eban_checked')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_trip public.trips%rowtype; v_tp public.traveller_profiles%rowtype; v_req uuid; v_fixed boolean;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'Sender') then
    raise exception 'Only sender accounts can book a trip';
  end if;
  if p_weight_kg is null or p_weight_kg <= 0 then raise exception 'Enter a valid weight'; end if;
  if coalesce(trim(p_item_description), '') = '' then raise exception 'Describe the item'; end if;
  if p_handover_mode not in ('direct', 'eban_checked') then raise exception 'Choose how the parcel travels'; end if;

  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found or v_trip.status <> 'open' or v_trip.departure_date < current_date then
    raise exception 'This trip is no longer available';
  end if;
  select * into v_tp from public.traveller_profiles where id = v_trip.traveller_id;
  if v_tp.user_id = auth.uid() then raise exception 'You cannot book your own trip'; end if;
  if v_tp.verification_status <> 'approved' then
    raise exception 'This traveler has not completed ID verification yet';
  end if;
  if v_trip.eban_checked_only and p_handover_mode = 'direct' then
    raise exception 'This traveler only carries EBAN-checked parcels';
  end if;
  select not allow_price_changes into v_fixed from public.platform_settings where id;
  if not v_fixed and v_trip.price_per_kg is null then raise exception 'This trip has no price set yet'; end if;
  if v_trip.available_kg < p_weight_kg then
    raise exception 'Only % kg left on this trip', v_trip.available_kg;
  end if;

  insert into public.delivery_requests (
    sender_id, origin_country, origin_city, destination_country, destination_city,
    item_type, item_description, weight_kg, item_value, urgency_level, preferred_date,
    special_handling_flags, status, matched_traveller_id, trip_id, agreed_price, handover_mode
  ) values (
    auth.uid(), v_trip.origin_country, v_trip.origin_city, v_trip.destination_country, v_trip.destination_city,
    p_item_type, p_item_description, p_weight_kg, coalesce(p_item_value, 0), 'standard', v_trip.departure_date,
    coalesce(p_flags, '{}'), 'matched', v_trip.traveller_id, v_trip.id,
    case when v_fixed then null else round(p_weight_kg * v_trip.price_per_kg, 2) end, p_handover_mode
  ) returning id into v_req;

  insert into public.matches (request_id, traveller_id, match_score, status)
  values (v_req, v_trip.traveller_id, 100, 'pending');
  update public.trips set available_kg = available_kg - p_weight_kg where id = v_trip.id;
  return v_req;
end $$;
revoke all on function public.book_trip(uuid, text, text, numeric, numeric, text[], text) from public, anon;
grant execute on function public.book_trip(uuid, text, text, numeric, numeric, text[], text) to authenticated;

create or replace function public.claim_request(p_request_id uuid, p_trip_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_trip public.trips%rowtype; v_tp public.traveller_profiles%rowtype; v_req public.delivery_requests%rowtype;
  v_price numeric; v_fixed boolean;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found then raise exception 'Trip not found'; end if;
  select * into v_tp from public.traveller_profiles where id = v_trip.traveller_id;
  if v_tp.user_id <> auth.uid() then raise exception 'You can only claim requests with your own trip'; end if;
  if v_tp.verification_status <> 'approved' then raise exception 'Complete ID verification before claiming requests'; end if;
  if v_trip.status <> 'open' or v_trip.departure_date < current_date then raise exception 'That trip is no longer open'; end if;

  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.status <> 'submitted' or v_req.matched_traveller_id is not null then
    raise exception 'This request has already been taken';
  end if;
  if v_req.sender_id = auth.uid() then raise exception 'You cannot claim your own request'; end if;
  if lower(trim(v_req.origin_city)) <> lower(trim(v_trip.origin_city))
     or lower(trim(v_req.destination_country)) <> lower(trim(v_trip.destination_country)) then
    raise exception 'This request is not on your trip route';
  end if;
  if v_trip.eban_checked_only and v_req.handover_mode = 'direct' then
    raise exception 'This sender chose direct handover, and your trip only takes EBAN-checked parcels';
  end if;
  if v_trip.available_kg < v_req.weight_kg then
    raise exception 'Not enough space left on this trip (% kg)', v_trip.available_kg;
  end if;

  select not allow_price_changes into v_fixed from public.platform_settings where id;
  v_price := case when v_fixed then public.traveler_pay_for(v_req.weight_kg) else coalesce(
    v_req.offered_price,
    case when v_trip.price_per_kg is null then null else round(v_req.weight_kg * v_trip.price_per_kg, 2) end) end;
  if v_price is null then raise exception 'Set a price per kg on your trip first'; end if;

  update public.delivery_requests
     set matched_traveller_id = v_trip.traveller_id, trip_id = v_trip.id,
         status = 'accepted_by_traveller', agreed_price = v_price
   where id = v_req.id;
  insert into public.matches (request_id, traveller_id, match_score, status)
  values (v_req.id, v_trip.traveller_id, 100, 'accepted');
  update public.trips set available_kg = available_kg - v_req.weight_kg where id = v_trip.id;
end $$;

-- Paying: traveler pay + EBAN fee + handling.
create or replace function public.report_payment_sent(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_req public.delivery_requests%rowtype; v_amount numeric; v_fee numeric; v_handling numeric;
begin
  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.sender_id <> auth.uid() then raise exception 'Request not found'; end if;
  if v_req.status <> 'accepted_by_traveller' or v_req.matched_traveller_id is null then
    raise exception 'The traveler must accept before you can pay';
  end if;
  if exists (select 1 from public.price_changes where request_id = v_req.id and status = 'pending') then
    raise exception 'Your traveler suggested a new price. Accept or decline it first';
  end if;
  if not public.has_evidence(v_req.id, 'payment_proof') then
    raise exception 'Please attach a screenshot or receipt of your payment first';
  end if;
  v_amount := coalesce(v_req.agreed_price, v_req.offered_price);
  if v_amount is null or v_amount <= 0 then raise exception 'No price has been agreed yet'; end if;
  if exists (select 1 from public.payments where request_id = v_req.id) then
    raise exception 'A payment has already been reported for this request';
  end if;
  v_fee := coalesce(public.service_fee_for(v_amount), 0);
  v_handling := case when v_req.handover_mode = 'eban_checked' then coalesce(v_req.handling_fee, 0) else 0 end;
  insert into public.payments (request_id, sender_id, amount, service_fee, handling_fee, status)
  values (v_req.id, v_req.sender_id, v_amount + v_fee + v_handling, v_fee, v_handling, 'pending');
end $$;

drop function if exists public.browse_open_trips();
create function public.browse_open_trips()
returns table(id uuid, origin_country text, origin_city text, destination_country text, destination_city text,
  departure_date date, arrival_date date, available_kg numeric, price_per_kg numeric, restricted_item_preferences text,
  traveller_first_name text, traveller_rating numeric, traveller_deliveries integer, traveller_verified boolean,
  is_mine boolean, eban_checked_only boolean)
language sql stable security definer set search_path = public as $$
  select t.id, t.origin_country, t.origin_city, t.destination_country, t.destination_city,
         t.departure_date, t.arrival_date, t.available_kg, t.price_per_kg, t.restricted_item_preferences,
         split_part(coalesce(tp.name, 'Traveler'), ' ', 1), tp.rating, tp.total_deliveries,
         (tp.verification_status = 'approved'), (tp.user_id = auth.uid()), t.eban_checked_only
  from public.trips t join public.traveller_profiles tp on tp.id = t.traveller_id
  where t.status = 'open' and t.departure_date >= current_date and t.available_kg > 0
  order by t.departure_date asc;
$$;
revoke all on function public.browse_open_trips() from public, anon;
grant execute on function public.browse_open_trips() to authenticated;

drop function if exists public.browse_open_requests();
create function public.browse_open_requests()
returns table(id uuid, origin_country text, origin_city text, destination_country text, destination_city text,
  item_type text, item_description text, weight_kg numeric, item_value numeric, urgency_level text, preferred_date date,
  special_handling_flags text[], offered_price numeric, created_at timestamptz, agreed_price numeric, handover_mode text)
language sql stable security definer set search_path = public as $$
  select dr.id, dr.origin_country, dr.origin_city, dr.destination_country, dr.destination_city,
         dr.item_type, dr.item_description, dr.weight_kg, dr.item_value, dr.urgency_level, dr.preferred_date,
         dr.special_handling_flags, dr.offered_price, dr.created_at, dr.agreed_price, dr.handover_mode
  from public.delivery_requests dr
  where dr.status = 'submitted' and dr.matched_traveller_id is null and dr.sender_id <> auth.uid()
    and (dr.preferred_date is null or dr.preferred_date >= current_date)
    and exists (select 1 from public.traveller_profiles me where me.user_id = auth.uid())
  order by dr.created_at desc;
$$;
revoke all on function public.browse_open_requests() from public, anon;
grant execute on function public.browse_open_requests() to authenticated;

grant execute on function public.quote_parcel(numeric, boolean) to anon, authenticated;
grant execute on function public.traveler_pay_for(numeric) to anon, authenticated;
grant execute on function public.handling_fee_for(numeric) to anon, authenticated;

-- Parcels already waiting for a traveler get the fixed price now (unpaid only).
update public.delivery_requests set weight_kg = weight_kg
 where status in ('submitted', 'matched', 'accepted_by_traveller')
   and not exists (select 1 from public.payments p where p.request_id = delivery_requests.id);
