-- Recipient details and a delivery code for every request.
--  * The sender says who receives the parcel (name, phone) and where they'll hand it over.
--    The matched traveller sees these only once the payment is held.
--  * Every request gets a private 4-digit delivery code. The sender passes it to the person
--    receiving the parcel; the traveller must enter it (plus the delivery photo) to mark the
--    parcel delivered. Five wrong tries lock it; the sender can still confirm receipt themselves.
-- Nobody reads the table directly: everything goes through the functions below.
-- Safe to run more than once.

create table if not exists public.request_handover (
  request_id uuid primary key references public.delivery_requests(id) on delete cascade,
  recipient_name text,
  recipient_phone text,
  pickup_note text,
  delivery_code text not null default lpad(((('x' || encode(extensions.gen_random_bytes(2), 'hex'))::bit(16)::int) % 10000)::text, 4, '0'),
  code_attempts integer not null default 0,
  code_confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.request_handover enable row level security;
revoke all on public.request_handover from anon, authenticated;

-- Every request gets its row (and code) the moment it's created, whichever way it was created.
create or replace function public.create_request_handover()
returns trigger language plpgsql security definer set search_path = public
as $function$
begin
  insert into public.request_handover (request_id) values (new.id) on conflict do nothing;
  return new;
end;
$function$;
revoke all on function public.create_request_handover() from public, anon, authenticated;
drop trigger if exists request_handover_on_insert on public.delivery_requests;
create trigger request_handover_on_insert after insert on public.delivery_requests
  for each row execute function public.create_request_handover();
insert into public.request_handover (request_id) select id from public.delivery_requests on conflict do nothing;

-- Sender: who receives it and where to hand it over. Editable until the request is finished.
create or replace function public.save_handover_details(p_request_id uuid, p_recipient_name text, p_recipient_phone text, p_pickup_note text)
returns void language plpgsql security definer set search_path = public
as $function$
declare v_req public.delivery_requests%rowtype;
begin
  select * into v_req from public.delivery_requests where id = p_request_id;
  if not found or v_req.sender_id is distinct from auth.uid() then raise exception 'Request not found'; end if;
  if v_req.status in ('completed', 'cancelled', 'refunded') then raise exception 'This request is finished, so its details can''t change'; end if;
  if length(coalesce(p_recipient_name, '')) > 80 or length(coalesce(p_recipient_phone, '')) > 30 or length(coalesce(p_pickup_note, '')) > 300 then
    raise exception 'That is too long';
  end if;
  insert into public.request_handover (request_id, recipient_name, recipient_phone, pickup_note, updated_at)
  values (p_request_id, nullif(trim(p_recipient_name), ''), nullif(trim(p_recipient_phone), ''), nullif(trim(p_pickup_note), ''), now())
  on conflict (request_id) do update
    set recipient_name = excluded.recipient_name, recipient_phone = excluded.recipient_phone,
        pickup_note = excluded.pickup_note, updated_at = now();
end;
$function$;

-- What each person may see. Sender: everything including the code. Matched traveller: the
-- recipient and pickup details once the payment is held, never the code. Admins: everything.
create or replace function public.get_handover_details(p_request_id uuid)
returns table (recipient_name text, recipient_phone text, pickup_note text, delivery_code text,
               code_confirmed boolean, attempts_left integer, details_visible boolean)
language plpgsql stable security definer set search_path = public
as $function$
declare
  v_req public.delivery_requests%rowtype;
  v_h public.request_handover%rowtype;
  v_is_sender boolean; v_is_traveller boolean; v_admin boolean; v_paid boolean;
begin
  select * into v_req from public.delivery_requests where id = p_request_id;
  if not found then return; end if;
  select * into v_h from public.request_handover where request_id = p_request_id;
  v_is_sender := v_req.sender_id = auth.uid();
  v_is_traveller := v_req.matched_traveller_id is not null and public.traveller_user(v_req.matched_traveller_id) = auth.uid();
  v_admin := public.is_admin();
  if not (v_is_sender or v_is_traveller or v_admin) then return; end if;
  v_paid := public.request_payment_held(p_request_id)
            or v_req.status in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit', 'delivered', 'completed', 'disputed');
  if v_is_sender or v_admin or v_paid then
    return query select v_h.recipient_name, v_h.recipient_phone, v_h.pickup_note,
      case when v_is_sender or v_admin then v_h.delivery_code end,
      v_h.code_confirmed_at is not null, greatest(5 - coalesce(v_h.code_attempts, 0), 0), true;
  else
    return query select null::text, null::text, null::text, null::text,
      v_h.code_confirmed_at is not null, greatest(5 - coalesce(v_h.code_attempts, 0), 0), false;
  end if;
end;
$function$;

-- Traveller at the door: the recipient reads out the code. Correct code + delivery photo = delivered.
create or replace function public.confirm_delivery_code(p_request_id uuid, p_code text)
returns text language plpgsql security definer set search_path = public
as $function$
declare v_req public.delivery_requests%rowtype; v_h public.request_handover%rowtype;
begin
  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.matched_traveller_id is null or public.traveller_user(v_req.matched_traveller_id) is distinct from auth.uid() then
    raise exception 'Request not found';
  end if;
  if v_req.status not in ('handed_to_traveller', 'in_transit') then raise exception 'This parcel can''t be marked delivered right now'; end if;
  if not public.request_payment_held(p_request_id) then raise exception 'This request has not been paid yet'; end if;
  if not public.has_evidence(p_request_id, 'delivery_photo') then raise exception 'Take a photo of the parcel at delivery first'; end if;
  insert into public.request_handover (request_id) values (p_request_id) on conflict do nothing;
  select * into v_h from public.request_handover where request_id = p_request_id for update;
  if v_h.code_confirmed_at is null then
    if v_h.code_attempts >= 5 then return 'locked'; end if;
    if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') is distinct from v_h.delivery_code then
      update public.request_handover set code_attempts = code_attempts + 1, updated_at = now() where request_id = p_request_id;
      return case when v_h.code_attempts + 1 >= 5 then 'locked' else 'wrong' end;
    end if;
    update public.request_handover set code_confirmed_at = now(), updated_at = now() where request_id = p_request_id;
  end if;
  update public.delivery_requests set status = 'delivered', delivered_at = now() where id = p_request_id;
  return 'ok';
end;
$function$;

revoke all on function public.save_handover_details(uuid, text, text, text) from public, anon;
revoke all on function public.get_handover_details(uuid) from public, anon;
revoke all on function public.confirm_delivery_code(uuid, text) from public, anon;
grant execute on function public.save_handover_details(uuid, text, text, text) to authenticated;
grant execute on function public.get_handover_details(uuid) to authenticated;
grant execute on function public.confirm_delivery_code(uuid, text) to authenticated;

-- Marking delivered directly (without the code) is no longer allowed for travellers.
create or replace function public.guard_request_update()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if current_user not in ('authenticated', 'anon') or public.is_admin() then
    return new;
  end if;

  if new.sender_id is distinct from old.sender_id
     or new.matched_traveller_id is distinct from old.matched_traveller_id
     or new.trip_id is distinct from old.trip_id
     or new.agreed_price is distinct from old.agreed_price then
    raise exception 'That field can only be changed through the app''s actions';
  end if;

  if new.item_type is distinct from old.item_type
     or new.item_description is distinct from old.item_description
     or new.weight_kg is distinct from old.weight_kg
     or new.item_value is distinct from old.item_value
     or new.special_handling_flags is distinct from old.special_handling_flags
     or new.urgency_level is distinct from old.urgency_level
     or new.offered_price is distinct from old.offered_price
     or new.origin_country is distinct from old.origin_country
     or new.origin_city is distinct from old.origin_city
     or new.destination_country is distinct from old.destination_country
     or new.destination_city is distinct from old.destination_city
     or new.preferred_date is distinct from old.preferred_date then
    if old.sender_id <> auth.uid() then
      raise exception 'Only the sender can change the parcel details';
    end if;
    if old.status not in ('draft', 'submitted') then
      raise exception 'The parcel details are locked once a traveller has taken the request. Cancel it or contact Eban to change them.';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'accepted_by_traveller' then
      if old.status <> 'matched' then raise exception 'Invalid status change'; end if;
    elsif new.status in ('handed_to_traveller', 'in_transit', 'delivered') then
      if not public.request_payment_held(new.id) then
        raise exception 'This request has not been paid yet';
      end if;
      if (new.status = 'handed_to_traveller' and old.status not in ('paid', 'dropped_off'))
         or (new.status = 'in_transit' and old.status <> 'handed_to_traveller')
         or (new.status = 'delivered' and old.status not in ('handed_to_traveller', 'in_transit')) then
        raise exception 'Invalid status change';
      end if;
      if new.status = 'handed_to_traveller' and not public.has_evidence(new.id, 'handover_photo') then
        raise exception 'Take a photo of the parcel when you collect it first';
      end if;
      if new.status = 'delivered' and not public.has_evidence(new.id, 'delivery_photo') then
        raise exception 'Take a photo of the parcel at delivery first';
      end if;
      if new.status = 'delivered' and not exists (
        select 1 from public.request_handover h where h.request_id = new.id and h.code_confirmed_at is not null
      ) then
        raise exception 'Enter the delivery code from the person receiving the parcel';
      end if;
    else
      raise exception 'That status can only be set through the app''s actions';
    end if;
  end if;

  if new.status = 'delivered' and old.status <> 'delivered' then
    new.delivered_at := now();
  end if;
  return new;
end;
$function$;

-- The sender can confirm receipt as soon as the traveller has the parcel, so a missing or
-- forgotten code never blocks a delivery that actually happened.
create or replace function public.confirm_receipt(p_request_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_req public.delivery_requests%rowtype;
  v_fee_pct numeric := 0;  -- platform commission %. Undecided, so 0 for now.
  v_gross numeric;
begin
  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.sender_id <> auth.uid() then raise exception 'Request not found'; end if;
  if v_req.status not in ('delivered', 'handed_to_traveller', 'in_transit') then
    raise exception 'The traveller has not collected this parcel yet';
  end if;

  v_gross := coalesce(v_req.agreed_price, 0);

  update public.delivery_requests
     set status = 'completed', pickup_confirmed_at = now(), delivered_at = coalesce(delivered_at, now())
   where id = v_req.id;
  update public.payments set status = 'released' where request_id = v_req.id and status = 'held';

  if not exists (select 1 from public.payouts where request_id = v_req.id) then
    insert into public.payouts (traveller_id, request_id, amount, status)
    values (v_req.matched_traveller_id, v_req.id, greatest(v_gross - round(v_gross * v_fee_pct / 100, 2), 0), 'pending');
  end if;

  update public.traveller_profiles
     set total_deliveries = total_deliveries + 1
   where id = v_req.matched_traveller_id;
end;
$function$;
