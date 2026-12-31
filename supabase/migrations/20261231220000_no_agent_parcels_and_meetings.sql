-- "No agent" parcels (sender and traveler meet each other), the new price table, meeting places agreed in the chat,
-- and calls that only open on the days they agreed to meet.
-- pricing.direct = {on, bonus, max_kg}: bonus is what the traveler earns on top for checking the parcel themselves.

-- 1. Prices: traveler $15 up to 5 kg, then $2 a kg. Handling $17 (airport transport $12 + agent $5). EBAN fee $5.
update public.platform_settings
   set pricing = pricing
     || jsonb_build_object('mode', 'smooth', 'max_kg', 23,
          'table', (select jsonb_agg(jsonb_build_object('kg', k, 'traveler', 15 + 2 * greatest(k - 5, 0), 'handling', 17, 'total', 37 + 2 * greatest(k - 5, 0)) order by k)
                      from generate_series(1, 23) k),
          'direct', jsonb_build_object('on', true, 'bonus', 5, 'max_kg', 5)),
       updated_at = now()
 where id;

create or replace function public.direct_rules(out is_on boolean, out bonus numeric, out max_kg numeric)
language sql stable security definer set search_path to 'public' as $$
  select coalesce((pricing->'direct'->>'on')::boolean, false),
         greatest(coalesce((pricing->'direct'->>'bonus')::numeric, 0), 0),
         coalesce((pricing->'direct'->>'max_kg')::numeric, 5)
  from public.platform_settings where id
$$;

create or replace function public.quote_parcel(p_weight numeric, p_eban_checked boolean default true)
returns table(traveler_pay numeric, eban_fee numeric, handling numeric, total numeric)
language sql stable security definer set search_path to 'public' as $$
  with t as (
    select public.traveler_pay_for(p_weight) + case when p_eban_checked or coalesce(p_weight, 0) <= 0 then 0 else (select bonus from public.direct_rules()) end as pay,
           case when p_eban_checked then public.handling_fee_for(p_weight) else 0 end as h,
           public.eban_fee_for_weight(p_weight, p_eban_checked) as f
  )
  select t.pay, t.f, t.h, t.pay + t.f + t.h from t;
$$;

-- 2. Small edits to existing functions. Each one must match exactly once, or the whole update stops.
create function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_from, ''))) / length(p_from) <> 1 then
    raise exception 'Patch does not match once in %: %', p_fn, p_from;
  end if;
  execute replace(d, p_from, p_to);
end $$;

select pg_temp.patch('public.price_parcel()',
  'new.agreed_price := public.traveler_pay_for(new.weight_kg);',
  'new.agreed_price := public.traveler_pay_for(new.weight_kg) + case when new.handover_mode = ''direct'' then (select bonus from public.direct_rules()) else 0 end;');
select pg_temp.patch('public.price_parcel()',
  'if new.status in (''paid'', ''dropped_off'',',
  'if new.handover_mode = ''direct'' and (tg_op = ''INSERT'' or new.weight_kg is distinct from old.weight_kg)
     and coalesce(new.weight_kg, 0) > (select max_kg from public.direct_rules()) then
    raise exception ''Without an agent, parcels go up to % kg'', (select max_kg from public.direct_rules());
  end if;
  if new.status in (''paid'', ''dropped_off'',');

select pg_temp.patch('public.guard_new_request()',
  'new.handover_mode := ''eban_checked'';',
  'if new.handover_mode is distinct from ''direct'' then
      new.handover_mode := ''eban_checked'';
    elsif not (select is_on from public.direct_rules()) then
      raise exception ''Parcels go through an EBAN agent for now'';
    end if;');

select pg_temp.patch('public.guard_request_update()',
  'or new.agreed_price is distinct from old.agreed_price then',
  'or new.agreed_price is distinct from old.agreed_price
     or new.handover_mode is distinct from old.handover_mode then');

select pg_temp.patch('public.book_trip(uuid,text,text,numeric,numeric,text[],text)',
  '* v_trip.price_per_kg, 2) end, ''eban_checked''',
  '* v_trip.price_per_kg, 2) end, case when p_handover_mode = ''direct'' then ''direct'' else ''eban_checked'' end');
select pg_temp.patch('public.book_trip(uuid,text,text,numeric,numeric,text[],text)',
  'if v_trip.available_kg < p_weight_kg then',
  'if p_handover_mode = ''direct'' and coalesce(v_trip.eban_checked_only, true) then
    raise exception ''This traveler only takes parcels checked by EBAN'';
  end if;
  if v_trip.available_kg < p_weight_kg then');

-- Photos are needed before a traveler accepts, with or without an agent. Without one, up to 8: one for each item.
select pg_temp.patch('public.guard_item_photos()', 'and coalesce(new.handover_mode, ''eban_checked'') = ''eban_checked''', '');
select pg_temp.patch('public.add_request_evidence(uuid,text,text,text)',
  'if public.item_photo_count(p_request) >= 3 then raise exception ''You can add up to 3 photos''; end if;',
  'if public.item_photo_count(p_request) >= (case when r.handover_mode = ''direct'' then 8 else 3 end) then
      raise exception ''You can add up to % photos'', case when r.handover_mode = ''direct'' then 8 else 3 end;
    end if;');

-- The chat opens once EBAN has confirmed the payment.
select pg_temp.patch('public.request_chat_open(uuid)', '''matched'', ''accepted_by_traveller'', ''paid''', '''paid''');

-- Nobody gets the other person's phone number: they chat and call inside the app.
create or replace function public.get_handover_contact(p_request_id uuid)
returns table(counterparty_role text, first_name text, phone text)
language plpgsql stable security definer set search_path to 'public' as $$
declare v_req public.delivery_requests%rowtype; v_tp public.traveller_profiles%rowtype;
begin
  select * into v_req from public.delivery_requests where id = p_request_id;
  if not found or v_req.status not in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit', 'delivered', 'completed', 'disputed') then return; end if;
  select * into v_tp from public.traveller_profiles where id = v_req.matched_traveller_id;
  if v_req.sender_id = auth.uid() and v_tp.id is not null then
    return query select 'traveller'::text, split_part(coalesce(v_tp.name, 'Traveler'), ' ', 1), null::text;
  elsif v_tp.user_id = auth.uid() then
    return query select 'sender'::text, split_part(coalesce(p.full_name, 'Sender'), ' ', 1), null::text from public.profiles p where p.id = v_req.sender_id;
  end if;
end $$;

-- 3. Meeting places
create table public.request_meetings (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  leg text not null check (leg in ('dropoff', 'pickup')),
  place text not null check (length(place) between 3 and 120),
  meet_at timestamptz not null,
  proposed_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'agreed', 'declined', 'replaced')),
  is_change boolean not null default false,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  reminded_at timestamptz
);
create index request_meetings_request_idx on public.request_meetings (request_id, created_at);
create index request_meetings_proposed_by_idx on public.request_meetings (proposed_by);
create unique index request_meetings_one_open on public.request_meetings (request_id, leg) where status = 'open';
create unique index request_meetings_one_agreed on public.request_meetings (request_id, leg) where status = 'agreed';
alter table public.request_meetings enable row level security;
revoke all on public.request_meetings from anon, authenticated;
grant select on public.request_meetings to authenticated;
create policy request_meetings_select on public.request_meetings for select to authenticated
  using (public.is_request_participant(request_id) and public.request_chat_open(request_id));

create or replace function public.meeting_tz(p_leg text) returns text language sql immutable set search_path to 'public' as $$
  select case when p_leg = 'pickup' then 'Indian/Mauritius' else 'Africa/Accra' end
$$;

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
  if v_old.id is not null and v_old.meet_at < now() + interval '12 hours' then
    raise exception 'It is less than 12 hours to go, so this can''t be changed here. Contact EBAN.';
  end if;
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

create or replace function public.answer_meeting(p_id uuid, p_agree boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
declare m public.request_meetings; r public.delivery_requests; v_me uuid := auth.uid(); v_trav uuid; v_name text; v_what text;
begin
  select request_id into m.request_id from public.request_meetings where id = p_id;
  select * into r from public.delivery_requests where id = m.request_id for update;
  select * into m from public.request_meetings where id = p_id for update;
  v_trav := public.traveller_user(r.matched_traveller_id);
  if m.id is null or r.id is null or v_me is null or (v_me is distinct from r.sender_id and v_me is distinct from v_trav) then raise exception 'Location not found'; end if;
  if m.proposed_by = v_me then raise exception 'The other person has to agree'; end if;
  if m.status <> 'open' or not public.request_chat_open(r.id) then raise exception 'This was already answered or changed'; end if;
  if p_agree and m.meet_at <= now() then raise exception 'That time has already passed. Enter a new one'; end if;
  if p_agree then
    update public.request_meetings set status = 'replaced' where request_id = m.request_id and leg = m.leg and status = 'agreed';
  end if;
  update public.request_meetings set status = case when p_agree then 'agreed' else 'declined' end, answered_at = now() where id = m.id;
  select split_part(coalesce(nullif(full_name, ''), 'Someone'), ' ', 1) into v_name from public.profiles where id = v_me;
  v_what := case m.leg when 'dropoff' then 'drop-off' else 'pick-up' end;
  perform public.notify(m.proposed_by, 'meeting',
    case when p_agree then v_name || ' agreed the ' || v_what else v_name || case when m.is_change then ' kept the old ' else ' can''t make that ' end || v_what end,
    m.place || ', ' || to_char(m.meet_at at time zone public.meeting_tz(m.leg), 'Dy FMDD Mon, HH24:MI') || '.',
    case when m.proposed_by = r.sender_id then '/sender/requests/' || r.id else public.traveller_request_link(r.id, r.matched_traveller_id) end || '?chat=1', r.id);
end $$;

-- 4. Calls: on the agreed day (local time there), and after it until the parcel has changed hands (late flights).
create or replace function public.calls_open(p_request_id uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.delivery_requests r
    join public.request_meetings m on m.request_id = r.id and m.status = 'agreed'
    cross join lateral (select (now() at time zone public.meeting_tz(m.leg))::date as today, (m.meet_at at time zone public.meeting_tz(m.leg))::date as day) d
    where r.id = p_request_id and r.handover_mode = 'direct'
      and r.status in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit', 'delivered')
      and (d.today = d.day
        or (d.today > d.day and m.leg = 'dropoff' and r.status in ('paid', 'dropped_off'))
        or (d.today > d.day and m.leg = 'pickup' and r.status in ('handed_to_traveller', 'in_transit'))))
$$;
select pg_temp.patch('public.start_call(uuid)', 'Calls open once the payment is confirmed', 'Calls open on the day you agreed to meet');

-- The traveler sees who collects the parcel from the pick-up day on (no agent).
select pg_temp.patch('public.get_handover_details(uuid)', 'if v_is_sender or v_admin or v_paid then',
  'if v_is_sender or v_admin or (v_paid and (v_req.handover_mode <> ''direct'' or v_req.status in (''delivered'', ''completed'', ''disputed'')
     or exists (select 1 from public.request_meetings m where m.request_id = v_req.id and m.leg = ''pickup'' and m.status = ''agreed''
                 and (now() at time zone public.meeting_tz(''pickup''))::date >= (m.meet_at at time zone public.meeting_tz(''pickup''))::date))) then');

-- 5. Traveler asks for a clearer photo before accepting (once an hour).
create or replace function public.ask_clearer_photo(p_request uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r public.delivery_requests; v_name text;
begin
  select * into r from public.delivery_requests where id = p_request;
  if r.id is null or auth.uid() is null or public.traveller_user(r.matched_traveller_id) is distinct from auth.uid() then raise exception 'Request not found'; end if;
  if r.status <> 'matched' then raise exception 'You can ask for photos before you accept'; end if;
  if exists (select 1 from public.notifications where request_id = r.id and type = 'photo_request' and created_at > now() - interval '1 hour') then
    raise exception 'You already asked. Give the sender a little time';
  end if;
  select split_part(coalesce(nullif(name, ''), 'Your traveler'), ' ', 1) into v_name from public.traveller_profiles where id = r.matched_traveller_id;
  perform public.notify(r.sender_id, 'photo_request', v_name || ' asked for clearer photos', 'Add new photos of the ' || public.request_label(r) || ' so they can accept.', '/sender/requests/' || r.id || '?step=book', r.id);
end $$;

-- 6. Reminder to both people, the day before each meeting.
create or replace function public.meeting_reminders() returns integer language plpgsql security definer set search_path to 'public' as $$
declare m record; n int := 0; v_msg text; v_title text;
begin
  for m in select x.*, r.sender_id, r.matched_traveller_id from public.request_meetings x join public.delivery_requests r on r.id = x.request_id
    where x.status = 'agreed' and x.reminded_at is null and x.meet_at between now() and now() + interval '24 hours'
      and r.status in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit') and (x.leg = 'pickup' or r.status in ('paid', 'dropped_off'))
  loop
    v_title := 'Reminder: ' || case m.leg when 'dropoff' then 'drop-off' else 'pick-up' end || ' coming up';
    v_msg := m.place || ', ' || to_char(m.meet_at at time zone public.meeting_tz(m.leg), 'Dy FMDD Mon, HH24:MI') || '. You can call each other in the app that day.';
    perform public.notify(m.sender_id, 'meeting', v_title, v_msg, '/sender/requests/' || m.request_id || '?chat=1', m.request_id);
    perform public.notify(public.traveller_user(m.matched_traveller_id), 'meeting', v_title, v_msg, public.traveller_request_link(m.request_id, m.matched_traveller_id) || '?chat=1', m.request_id);
    update public.request_meetings set reminded_at = now() where id = m.id;
    n := n + 1;
  end loop;
  return n;
end $$;
select cron.schedule('eban-meeting-reminders', '50 * * * *', 'select public.meeting_reminders()');

revoke all on function public.propose_meeting(uuid, text, text, date, time), public.answer_meeting(uuid, boolean), public.ask_clearer_photo(uuid), public.meeting_reminders(), public.meeting_tz(text), public.direct_rules() from public, anon, authenticated;
grant execute on function public.propose_meeting(uuid, text, text, date, time), public.answer_meeting(uuid, boolean), public.ask_clearer_photo(uuid) to authenticated;
revoke all on function public.calls_open(uuid), public.get_handover_contact(uuid) from public, anon;
grant execute on function public.calls_open(uuid), public.get_handover_contact(uuid) to authenticated;
