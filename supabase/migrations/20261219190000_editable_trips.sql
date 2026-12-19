-- 17: Travelers can edit their trips, safely.
-- Once a trip has a booking, its route and departure date are locked (the sender booked that flight).
-- Changing the space keeps what is already booked: available space moves by the same amount,
-- and it can't go below what senders have booked. A new price applies to new bookings only:
-- a booked parcel keeps the price agreed for it.
create or replace function public.guard_trip_update()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_booked boolean;
  v_used numeric;
begin
  v_booked := exists (
    select 1 from public.delivery_requests
     where trip_id = old.id
       and status in ('matched', 'accepted_by_traveller', 'paid', 'dropped_off', 'handed_to_traveller', 'in_transit', 'delivered', 'disputed'));

  if v_booked and (
       new.origin_city is distinct from old.origin_city or new.origin_country is distinct from old.origin_country
    or new.destination_city is distinct from old.destination_city or new.destination_country is distinct from old.destination_country
    or new.departure_date is distinct from old.departure_date) then
    raise exception 'This trip has bookings, so its route and departure date can''t change. Message your senders, or cancel the bookings first';
  end if;

  if new.capacity_kg is distinct from old.capacity_kg then
    v_used := greatest(old.capacity_kg - old.available_kg, 0);
    if new.capacity_kg < v_used then
      raise exception 'Senders have already booked % kg on this trip, so the space can''t be less than that', v_used;
    end if;
    new.available_kg := new.capacity_kg - v_used;
    if new.status = 'full' and new.available_kg > 0 then new.status := 'open'; end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_trip_update on public.trips;
create trigger guard_trip_update before update on public.trips
for each row execute function public.guard_trip_update();
