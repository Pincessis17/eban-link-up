-- Sender booking, new design:
--   * every parcel is EBAN-checked (no more "direct")
--   * a sender must have sent in their ID and face check (approved or waiting) before booking
--   * "who drops it off" and "who collects it" can each be the sender or someone else

alter table public.request_handover
  add column if not exists dropoff_by text not null default 'me' check (dropoff_by in ('me', 'other')),
  add column if not exists dropoff_name text,
  add column if not exists dropoff_phone text,
  add column if not exists pickup_by text not null default 'other' check (pickup_by in ('me', 'other'));

create or replace function public.sender_checks_sent(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select status in ('pending', 'approved') from public.id_documents
                   where user_id = p_user order by created_at desc limit 1), false)
     and coalesce((select status in ('pending', 'approved') from public.identity_checks
                   where user_id = p_user order by created_at desc limit 1), false);
$$;
revoke all on function public.sender_checks_sent(uuid) from public, anon;
grant execute on function public.sender_checks_sent(uuid) to authenticated;

create or replace function public.save_handover_people(
  p_request_id uuid,
  p_dropoff_by text, p_dropoff_name text, p_dropoff_phone text,
  p_pickup_by text, p_recipient_name text, p_recipient_phone text,
  p_pickup_note text default null
) returns void language plpgsql security definer set search_path = public as $$
declare v_req public.delivery_requests%rowtype; v_me public.profiles%rowtype;
begin
  select * into v_req from public.delivery_requests where id = p_request_id;
  if not found or v_req.sender_id is distinct from auth.uid() then raise exception 'Request not found'; end if;
  if v_req.status in ('completed', 'cancelled', 'refunded') then raise exception 'This request is finished, so its details can''t change'; end if;
  if p_dropoff_by not in ('me', 'other') or p_pickup_by not in ('me', 'other') then raise exception 'Choose who drops it off and who collects it'; end if;
  if length(coalesce(p_dropoff_name, '')) > 80 or length(coalesce(p_recipient_name, '')) > 80
     or length(coalesce(p_dropoff_phone, '')) > 30 or length(coalesce(p_recipient_phone, '')) > 30
     or length(coalesce(p_pickup_note, '')) > 300 then
    raise exception 'That is too long';
  end if;
  if p_dropoff_by = 'other' and (length(trim(coalesce(p_dropoff_name, ''))) < 2 or length(regexp_replace(coalesce(p_dropoff_phone, ''), '\D', '', 'g')) < 7) then
    raise exception 'Add the name and phone of the person dropping it off';
  end if;
  if p_pickup_by = 'other' and (length(trim(coalesce(p_recipient_name, ''))) < 2 or length(regexp_replace(coalesce(p_recipient_phone, ''), '\D', '', 'g')) < 7) then
    raise exception 'Add the name and phone of the person collecting it';
  end if;
  select * into v_me from public.profiles where id = auth.uid();

  insert into public.request_handover as h (request_id, dropoff_by, dropoff_name, dropoff_phone, pickup_by, recipient_name, recipient_phone, pickup_note, updated_at)
  values (
    p_request_id, p_dropoff_by,
    case when p_dropoff_by = 'other' then trim(p_dropoff_name) end,
    case when p_dropoff_by = 'other' then trim(p_dropoff_phone) end,
    p_pickup_by,
    case when p_pickup_by = 'other' then trim(p_recipient_name) else v_me.full_name end,
    case when p_pickup_by = 'other' then trim(p_recipient_phone) else v_me.phone end,
    nullif(trim(coalesce(p_pickup_note, '')), ''), now()
  )
  on conflict (request_id) do update set
    dropoff_by = excluded.dropoff_by, dropoff_name = excluded.dropoff_name, dropoff_phone = excluded.dropoff_phone,
    pickup_by = excluded.pickup_by, recipient_name = excluded.recipient_name, recipient_phone = excluded.recipient_phone,
    pickup_note = coalesce(excluded.pickup_note, h.pickup_note), updated_at = now();
end $$;
revoke all on function public.save_handover_people(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_handover_people(uuid, text, text, text, text, text, text, text) to authenticated;

-- book_trip: same signature, but always EBAN-checked and checks must be sent in.
create or replace function public.book_trip(p_trip_id uuid, p_item_type text, p_item_description text, p_weight_kg numeric, p_item_value numeric, p_flags text[] default '{}'::text[], p_handover_mode text default 'eban_checked'::text)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare
  v_trip public.trips%rowtype; v_tp public.traveller_profiles%rowtype; v_req uuid; v_fixed boolean;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'Sender') then
    raise exception 'Only sender accounts can book a trip';
  end if;
  if not public.sender_checks_sent(auth.uid()) then
    raise exception 'Send in your ID and face check first. It takes about 2 minutes.';
  end if;
  if p_weight_kg is null or p_weight_kg <= 0 then raise exception 'Enter a valid weight'; end if;
  if coalesce(trim(p_item_description), '') = '' then raise exception 'Describe the item'; end if;

  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found or v_trip.status <> 'open' or v_trip.departure_date < current_date then
    raise exception 'This trip is no longer available';
  end if;
  select * into v_tp from public.traveller_profiles where id = v_trip.traveller_id;
  if v_tp.user_id = auth.uid() then raise exception 'You cannot book your own trip'; end if;
  if v_tp.verification_status <> 'approved' then
    raise exception 'This traveler has not completed ID verification yet';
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
    case when v_fixed then null else round(p_weight_kg * v_trip.price_per_kg, 2) end, 'eban_checked'
  ) returning id into v_req;

  insert into public.matches (request_id, traveller_id, match_score, status)
  values (v_req, v_trip.traveller_id, 100, 'pending');
  update public.trips set available_kg = available_kg - p_weight_kg where id = v_trip.id;
  return v_req;
end $function$;
