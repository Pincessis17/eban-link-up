-- Agent screens: the Accra agent books when the traveler collects the sealed parcel (A4),
-- and the jobs list carries what the mockup cards show.

alter table public.parcel_checks
  add column if not exists collect_at timestamptz,
  add column if not exists collect_place text,
  add column if not exists collect_note text,
  add column if not exists collect_maps_url text,
  add column if not exists pickup_maps_url text,
  add column if not exists here_stage text,
  add column if not exists here_at timestamptz,
  add column if not exists agent_here_stage text,
  add column if not exists agent_here_at timestamptz;

-- A Google Maps link, or null. Anything else is refused so the button can't send people elsewhere.
create or replace function public.clean_maps_url(p_url text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if v is null then return null; end if;
  if length(v) > 500 or v !~* '^https://(maps\.app\.goo\.gl/|goo\.gl/maps/|(www\.)?google\.[a-z.]+/maps|maps\.google\.[a-z.]+/)' then
    raise exception 'Paste a Google Maps link (Share > Copy link)';
  end if;
  return v;
end $$;

create or replace function public.agent_set_collect(p_request uuid, p_when timestamptz, p_place text, p_note text default null, p_maps_url text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks;
  v_place text := left(nullif(btrim(coalesce(p_place, '')), ''), 200);
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  if p_when is null then raise exception 'Pick a date and time'; end if;
  if v_place is null then raise exception 'Say where to collect it'; end if;
  if p_when < now() - interval '1 hour' then raise exception 'That time has passed'; end if;
  select * into r from public.delivery_requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status <> 'checked' then raise exception 'This parcel is not sealed and waiting for the traveler'; end if;
  update public.parcel_checks set collect_at = p_when, collect_place = v_place, collect_note = v_note,
         collect_maps_url = public.clean_maps_url(p_maps_url) where request_id = p_request;
  if r.matched_traveller_id is not null then
    perform public.notify(public.traveller_user(r.matched_traveller_id), 'eban_collect_booked',
      case when c.collect_at is null then 'Collection time booked' else 'Collection time changed' end,
      'Collect the sealed parcel: ' || to_char(p_when at time zone 'Africa/Accra', 'Dy FMDD Mon, HH24:MI') || ' at ' || v_place || '.' || coalesce(' ' || v_note, ''),
      public.traveller_request_link(r.id, r.matched_traveller_id), r.id);
  end if;
end $$;
revoke all on function public.agent_set_collect(uuid, timestamptz, text, text, text) from public, anon;
grant execute on function public.agent_set_collect(uuid, timestamptz, text, text, text) to authenticated;

create or replace function public.get_parcel_check(p_request uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks; v_sender boolean; v_trav boolean; v_agent boolean; v_name text; v_pts jsonb; v_left int;
begin
  select * into r from public.delivery_requests where id = p_request;
  if not found then return null; end if;
  v_sender := r.sender_id = auth.uid();
  v_trav := r.matched_traveller_id is not null and public.traveller_user(r.matched_traveller_id) = auth.uid();
  v_agent := public.is_agent();
  if not (v_sender or v_trav or v_agent) then return null; end if;
  select eban_points into v_pts from public.platform_settings where id;
  select * into c from public.parcel_checks where request_id = p_request;
  if not found then return jsonb_build_object('status', null, 'points', v_pts); end if;
  select split_part(coalesce(nullif(full_name, ''), 'EBAN'), ' ', 1) into v_name from public.profiles where id = c.checked_by;
  if v_agent then
    select greatest(5 - coalesce(code_attempts, 0), 0) into v_left from public.request_handover where request_id = p_request;
  end if;
  return jsonb_build_object(
    'status', c.status,
    'dropoff_code', case when v_sender or v_agent then c.dropoff_code end,
    'traveler_code', case when v_trav or v_agent then c.traveler_code end,
    'dropoff_slot', c.dropoff_slot, 'checked_at', c.checked_at, 'checked_by', v_name,
    'weight_kg', c.weight_kg, 'contents_match', c.contents_match, 'seal_number', c.seal_number,
    'refused_reason', c.refused_reason, 'handed_at', c.handed_at, 'arrival_at', c.arrival_at,
    'arrival_weight_kg', c.arrival_weight_kg, 'seal_intact', c.seal_intact, 'collected_at', c.collected_at,
    'code_attempts_left', v_left,
    'dropoff_at', c.dropoff_at, 'dropoff_note', c.dropoff_note,
    'pickup_at', case when v_sender or v_agent then c.pickup_at end,
    'pickup_place', case when v_sender or v_agent then c.pickup_place end,
    'pickup_note', case when v_sender or v_agent then c.pickup_note end,
    'collect_at', case when v_trav or v_agent then c.collect_at end,
    'collect_place', case when v_trav or v_agent then c.collect_place end,
    'collect_note', case when v_trav or v_agent then c.collect_note end,
    'collect_maps_url', case when v_trav or v_agent then c.collect_maps_url end,
    'pickup_maps_url', case when v_sender or v_agent then c.pickup_maps_url end,
    'here_stage', c.here_stage, 'here_at', c.here_at,
    'agent_here_stage', c.agent_here_stage, 'agent_here_at', c.agent_here_at,
    'points', v_pts);
end $$;

drop function if exists public.agent_jobs();
create function public.agent_jobs()
returns table(request_id uuid, check_status text, request_status text, item_type text, item_description text, weight_kg numeric,
  sender_name text, traveler_name text, traveler_phone text, departure_date date, dropoff_slot text, seal_number text,
  created_at timestamptz, code_locked boolean, dropoff_at timestamptz, dropoff_note text,
  sender_full text, traveler_full text, traveler_verified boolean, arrival_date date, airline text, flight_number text,
  dropoff_by text, dropoff_name text, pickup_by text, recipient_name text,
  collect_at timestamptz, collect_place text, pickup_at timestamptz, pickup_place text, arrival_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  return query
  select c.request_id, c.status, r.status, r.item_type, r.item_description, r.weight_kg,
         split_part(coalesce(nullif(p.full_name, ''), 'Sender'), ' ', 1), split_part(coalesce(tp.name, 'Traveler'), ' ', 1), tp.phone,
         t.departure_date, c.dropoff_slot, c.seal_number, c.created_at,
         coalesce(h.code_attempts, 0) >= 5, c.dropoff_at, c.dropoff_note,
         nullif(p.full_name, ''), tp.name, tp.verification_status = 'approved', t.arrival_date, t.airline, t.flight_number,
         h.dropoff_by, h.dropoff_name, h.pickup_by, h.recipient_name,
         c.collect_at, c.collect_place, c.pickup_at, c.pickup_place, c.arrival_at
  from public.parcel_checks c
  join public.delivery_requests r on r.id = c.request_id
  left join public.profiles p on p.id = r.sender_id
  left join public.traveller_profiles tp on tp.id = r.matched_traveller_id
  left join public.trips t on t.id = r.trip_id
  left join public.request_handover h on h.request_id = c.request_id
  where c.status in ('awaiting_dropoff', 'checked', 'with_traveler', 'at_arrivals', 'seal_problem')
  order by c.dropoff_at nulls last, coalesce(t.departure_date, current_date + 365), c.created_at;
end $$;
revoke all on function public.agent_jobs() from public, anon;
grant execute on function public.agent_jobs() to authenticated;

-- Pick-up now takes a Maps link too.
drop function if exists public.agent_set_pickup(uuid, timestamptz, text, text);
create function public.agent_set_pickup(p_request uuid, p_when timestamptz, p_place text, p_note text default null, p_maps_url text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks;
  v_place text := left(nullif(btrim(coalesce(p_place, '')), ''), 200);
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  if p_when is null then raise exception 'Pick a date and time'; end if;
  if v_place is null then raise exception 'Say where to collect it'; end if;
  if p_when < now() - interval '1 hour' then raise exception 'That time has passed'; end if;
  select * into r from public.delivery_requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status not in ('with_traveler', 'at_arrivals') then
    raise exception 'This parcel is not waiting for pick-up';
  end if;
  update public.parcel_checks set pickup_at = p_when, pickup_place = v_place, pickup_note = v_note,
         pickup_maps_url = public.clean_maps_url(p_maps_url) where request_id = p_request;
  perform public.notify(r.sender_id, 'eban_pickup_booked',
    case when c.pickup_at is null then 'Pick-up booked' else 'Pick-up time changed' end,
    'Pick-up: ' || to_char(p_when at time zone 'Indian/Mauritius', 'Dy FMDD Mon, HH24:MI') || ' at ' || v_place || '.' || coalesce(' ' || v_note, ''),
    '/sender/requests/' || r.id || '?step=collect', r.id);
end $$;
revoke all on function public.agent_set_pickup(uuid, timestamptz, text, text, text) from public, anon;
grant execute on function public.agent_set_pickup(uuid, timestamptz, text, text, text) to authenticated;

-- Admin: the fixed EBAN places (name, address, Maps link, one line of directions).
create or replace function public.admin_set_points(p_points jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare k text; v_out jsonb := '{}'::jsonb; v_old jsonb; v jsonb;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select coalesce(eban_points, '{}'::jsonb) into v_old from public.platform_settings where id;
  foreach k in array array['dropoff', 'departure', 'arrival', 'collection'] loop
    v := coalesce(v_old -> k, '{}'::jsonb);
    if p_points ? k then
      v := v || jsonb_strip_nulls(jsonb_build_object(
        'name', left(nullif(btrim(p_points -> k ->> 'name'), ''), 120),
        'place', left(nullif(btrim(p_points -> k ->> 'place'), ''), 200),
        'address', left(nullif(btrim(p_points -> k ->> 'address'), ''), 200)));
      v := v || jsonb_build_object(
        'maps_url', public.clean_maps_url(p_points -> k ->> 'maps_url'),
        'directions', left(nullif(btrim(coalesce(p_points -> k ->> 'directions', '')), ''), 200));
    end if;
    v_out := v_out || jsonb_build_object(k, v);
  end loop;
  update public.platform_settings set eban_points = v_out where id;
end $$;
revoke all on function public.admin_set_points(jsonb) from public, anon;
grant execute on function public.admin_set_points(jsonb) to authenticated;

-- "I'm here": the sender or traveler tells the EBAN agents they have arrived at the meeting spot.
create or replace function public.im_here(p_request uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks; v_sender boolean; v_trav boolean;
  v_stage text; v_base text; v_name text; v_agent uuid; v_what text;
begin
  select * into r from public.delivery_requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  v_sender := r.sender_id = auth.uid();
  v_trav := r.matched_traveller_id is not null and public.traveller_user(r.matched_traveller_id) = auth.uid();
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null then raise exception 'Nothing to meet for yet'; end if;
  v_stage := case
    when v_sender and c.status = 'awaiting_dropoff' then 'dropoff'
    when v_trav and c.status = 'checked' then 'collect'
    when v_trav and c.status = 'with_traveler' then 'arrivals'
    when v_sender and c.status = 'at_arrivals' then 'pickup' end;
  if v_stage is null then raise exception 'There is no meeting for you right now'; end if;
  -- One tap is enough: don't ping the agents again within 3 minutes.
  if c.here_stage = v_stage and c.here_at > now() - interval '3 minutes' then return v_stage; end if;
  update public.parcel_checks set here_stage = v_stage, here_at = now() where request_id = p_request;
  v_base := case when v_stage in ('dropoff', 'collect') then 'Accra' else 'Mauritius' end;
  v_what := case v_stage when 'dropoff' then 'for drop-off' when 'collect' then 'to collect the parcel'
                         when 'arrivals' then 'at arrivals' else 'for pick-up' end;
  select coalesce(nullif(split_part(full_name, ' ', 1), ''), 'Your customer') into v_name from public.profiles where id = auth.uid();
  for v_agent in
    select user_id from public.eban_agents where base is null or base = v_base
    union select id from public.profiles where role = 'Admin'
  loop
    perform public.notify(v_agent, 'im_here', v_name || ' is here ' || v_what,
      public.request_label(r) || '. Go and meet them.', '/agent/parcels/' || r.id, r.id);
  end loop;
  return v_stage;
end $$;
revoke all on function public.im_here(uuid) from public, anon;
grant execute on function public.im_here(uuid) to authenticated;

-- The agent's side: "I'm at the spot", sent to the sender or traveler they are meeting.
create or replace function public.agent_im_here(p_request uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.delivery_requests; c public.parcel_checks; v_stage text; v_to uuid; v_link text; v_where text;
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  select * into r from public.delivery_requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  select * into c from public.parcel_checks where request_id = p_request for update;
  v_stage := case c.status when 'awaiting_dropoff' then 'dropoff' when 'checked' then 'collect'
                           when 'with_traveler' then 'arrivals' when 'at_arrivals' then 'pickup' end;
  if v_stage is null then raise exception 'There is no meeting for this parcel right now'; end if;
  if c.agent_here_stage = v_stage and c.agent_here_at > now() - interval '3 minutes' then return v_stage; end if;
  update public.parcel_checks set agent_here_stage = v_stage, agent_here_at = now() where request_id = p_request;
  if v_stage in ('collect', 'arrivals') then
    v_to := public.traveller_user(r.matched_traveller_id);
    v_link := public.traveller_request_link(r.id, r.matched_traveller_id);
  else
    v_to := r.sender_id;
    v_link := '/sender/requests/' || r.id;
  end if;
  v_where := case v_stage when 'dropoff' then 'at the drop-off point' when 'collect' then 'at the departures meeting point'
                          when 'arrivals' then 'at arrivals' else 'at the pick-up point' end;
  if v_to is not null then
    perform public.notify(v_to, 'agent_here', 'Your EBAN agent is here', 'Your agent is waiting ' || v_where || '.', v_link, r.id);
  end if;
  return v_stage;
end $$;
revoke all on function public.agent_im_here(uuid) from public, anon;
grant execute on function public.agent_im_here(uuid) to authenticated;

-- Anyone signed in can read the EBAN places (they show on sender and traveler pages anyway).
create or replace function public.get_eban_points()
returns jsonb language sql stable security definer set search_path = public as $$
  select eban_points from public.platform_settings where id;
$$;
revoke all on function public.get_eban_points() from public, anon;
grant execute on function public.get_eban_points() to authenticated;
