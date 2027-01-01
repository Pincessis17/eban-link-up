-- The sender and the traveler decide, not EBAN:
-- 1. no separate weight limit for parcels with no agent (only the limit that every parcel has),
-- 2. an agreed place can be changed at any time, as long as the other person agrees.

update public.platform_settings
set pricing = jsonb_set(pricing, '{direct,max_kg}', pricing->'max_kg')
where pricing->'direct' is not null and pricing->'max_kg' is not null;

create or replace function public.propose_meeting(p_request uuid, p_leg text, p_place text, p_date date, p_time time)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare r public.delivery_requests; v_me uuid := auth.uid(); v_trav uuid; v_dep date; v_at timestamptz; v_old public.request_meetings; v_id uuid; v_name text; v_place text := trim(coalesce(p_place, ''));
begin
  select * into r from public.delivery_requests where id = p_request for update;
  v_trav := public.traveller_user(r.matched_traveller_id);
  if r.id is null or v_me is null or (v_me is distinct from r.sender_id and v_me is distinct from v_trav) then raise exception 'Request not found'; end if;
  if r.handover_mode <> 'direct' then raise exception 'EBAN sets the time and place for this parcel'; end if;
  if p_leg is null or p_leg not in ('dropoff', 'pickup') then raise exception 'Choose drop-off or pick-up'; end if;
  if (p_leg = 'dropoff' and r.status not in ('paid', 'dropped_off'))
     or (p_leg = 'pickup' and r.status not in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit')) then
    raise exception 'This can''t be changed right now';
  end if;
  if length(v_place) < 3 or length(v_place) > 120 then raise exception 'Enter the location'; end if;
  if p_date is null or p_time is null then raise exception 'Enter the day and the time'; end if;
  v_at := (p_date + p_time) at time zone public.meeting_tz(p_leg);
  if v_at <= now() then raise exception 'That time has already passed'; end if;
  if p_date > current_date + 180 then raise exception 'Check the day: that is too far away'; end if;
  select departure_date into v_dep from public.trips where id = r.trip_id;
  if v_dep is not null and p_leg = 'dropoff' and p_date > v_dep then raise exception 'The drop-off must be before the flight on %', to_char(v_dep, 'FMDD Mon'); end if;
  if v_dep is not null and p_leg = 'pickup' and p_date < v_dep then raise exception 'The pick-up must be after the flight on %', to_char(v_dep, 'FMDD Mon'); end if;
  select * into v_old from public.request_meetings where request_id = r.id and leg = p_leg and status = 'agreed';
  if (select count(*) from public.request_meetings where request_id = r.id and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many changes today. Contact EBAN.';
  end if;
  update public.request_meetings set status = 'replaced', answered_at = now() where request_id = r.id and leg = p_leg and status = 'open';
  insert into public.request_meetings (request_id, leg, place, meet_at, proposed_by, is_change)
  values (r.id, p_leg, v_place, v_at, v_me, v_old.id is not null) returning id into v_id;
  select split_part(coalesce(nullif(full_name, ''), 'Someone'), ' ', 1) into v_name from public.profiles where id = v_me;
  perform public.notify(case when v_me = r.sender_id then v_trav else r.sender_id end, 'meeting',
    v_name || case when v_old.id is not null then ' wants to change the ' else ' entered the ' end || case p_leg when 'dropoff' then 'drop-off' else 'pick-up' end,
    v_place || ', ' || to_char(v_at at time zone public.meeting_tz(p_leg), 'Dy FMDD Mon, HH24:MI') || '. Open the chat to answer.',
    case when v_me = r.sender_id then public.traveller_request_link(r.id, r.matched_traveller_id) else '/sender/requests/' || r.id end || '?chat=1', r.id);
  return v_id;
end $$;
