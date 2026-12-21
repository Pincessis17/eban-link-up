-- 24. The EBAN agent sets the drop-off date and time. The sender's slot pick stays as "Times that suit you".
-- Needs 22 first (get_parcel_check and agent_jobs build on it). Safe to run more than once.

alter table public.parcel_checks add column if not exists dropoff_at timestamptz;
alter table public.parcel_checks add column if not exists dropoff_note text;

create or replace function public.agent_set_dropoff(p_request uuid, p_when timestamptz, p_note text default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare r public.delivery_requests; c public.parcel_checks; v_place text; v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200);
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  if p_when is null then raise exception 'Pick a date and time'; end if;
  if p_when < now() - interval '1 hour' then raise exception 'That time has passed'; end if;
  select * into r from public.delivery_requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status <> 'awaiting_dropoff' then raise exception 'This parcel is not waiting for drop-off'; end if;
  if c.dropoff_at is not distinct from p_when and c.dropoff_note is not distinct from v_note then return; end if;

  update public.parcel_checks set dropoff_at = p_when, dropoff_note = v_note where request_id = p_request;

  select coalesce(nullif(eban_points->'dropoff'->>'name', ''), 'the EBAN point') into v_place from public.platform_settings where id;
  perform public.notify(r.sender_id, 'eban_dropoff_booked',
    case when c.dropoff_at is null then 'Drop-off booked' else 'Drop-off time changed' end,
    'Drop-off booked: ' || to_char(p_when at time zone 'Africa/Accra', 'Dy FMDD Mon, HH24:MI') || ' at ' || coalesce(v_place, 'the EBAN point') || '.'
      || coalesce(' ' || v_note, ''),
    '/sender/requests/' || r.id || '?step=dropoff', r.id);
end $$;
revoke all on function public.agent_set_dropoff(uuid, timestamptz, text) from public, anon;
grant execute on function public.agent_set_dropoff(uuid, timestamptz, text) to authenticated;

-- Sender, traveler and agents see the booked drop-off time.
create or replace function public.get_parcel_check(p_request uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $$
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
    'points', v_pts);
end $$;


-- Agent desk: return dropoff_at and sort by it. The return type changes, so drop first.
drop function if exists public.agent_jobs();
create function public.agent_jobs()
returns table(request_id uuid, check_status text, request_status text, item_type text, item_description text, weight_kg numeric,
              sender_name text, traveler_name text, traveler_phone text, departure_date date, dropoff_slot text, seal_number text,
              created_at timestamptz, code_locked boolean, dropoff_at timestamptz, dropoff_note text)
language plpgsql
stable security definer
set search_path to 'public'
as $$
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  return query
  select c.request_id, c.status, r.status, r.item_type, r.item_description, r.weight_kg,
         split_part(coalesce(nullif(p.full_name, ''), 'Sender'), ' ', 1), split_part(coalesce(tp.name, 'Traveler'), ' ', 1), tp.phone,
         t.departure_date, c.dropoff_slot, c.seal_number, c.created_at,
         coalesce(h.code_attempts, 0) >= 5, c.dropoff_at, c.dropoff_note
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
