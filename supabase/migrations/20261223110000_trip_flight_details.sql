-- Post a trip (traveler mockup T2): airline and flight number, both optional.
alter table public.trips
  add column if not exists airline text check (airline is null or length(airline) <= 60),
  add column if not exists flight_number text check (flight_number is null or length(flight_number) <= 12);
