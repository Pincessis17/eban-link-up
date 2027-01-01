-- Photos of the items can come later, with or without an EBAN agent. The sender lists the items when booking and adds photos if
-- they have them. The traveler chooses: ask for photos first, or accept from the list. The sender can add photos until the drop-off,
-- and is reminded the day before about anything that still has none.

alter table public.delivery_requests add column if not exists photos_asked_at timestamptz;

-- 1. A traveler can accept without photos, and sees open requests that have none yet.
drop trigger if exists guard_item_photos on public.delivery_requests;
drop function if exists public.guard_item_photos();
do $do$
declare v_def text := pg_get_functiondef('public.browse_open_requests()'::regprocedure); v_old text := E'\n    and public.item_photo_count(dr.id) > 0';
begin
  if position(v_old in v_def) = 0 then raise exception 'browse_open_requests has changed: check it by hand'; end if;
  execute replace(v_def, v_old, '');
end $do$;

-- 2. What still has no photo. No agent: each listed item. With an agent: the parcel as a whole.
create or replace function public.items_without_photo(p_request uuid)
returns text[] language sql stable security definer set search_path to 'public' as $$
  select case when r.handover_mode = 'direct' then
      coalesce((select array_agg(i.name order by i.n) from regexp_split_to_table(coalesce(r.item_description, ''), '\s*,\s*') with ordinality as i(name, n)
        where trim(i.name) <> '' and not exists (select 1 from public.request_evidence e where e.request_id = r.id and e.kind = 'item_photo' and e.note = trim(i.name))), '{}')
    when public.item_photo_count(r.id) = 0 then array['the items'] else '{}' end
  from public.delivery_requests r where r.id = p_request
$$;

-- 3. The traveler asks for photos (once an hour).
create or replace function public.ask_clearer_photo(p_request uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r public.delivery_requests; v_name text; v_missing text[];
begin
  select * into r from public.delivery_requests where id = p_request for update;
  if r.id is null or auth.uid() is null or public.traveller_user(r.matched_traveller_id) is distinct from auth.uid() then raise exception 'Request not found'; end if;
  if r.status <> 'matched' then raise exception 'You can ask for photos before you accept'; end if;
  if r.photos_asked_at > now() - interval '1 hour' then raise exception 'You already asked. Give the sender a little time'; end if;
  v_missing := public.items_without_photo(r.id);
  update public.delivery_requests set photos_asked_at = now() where id = r.id;
  select split_part(coalesce(nullif(name, ''), 'Your traveler'), ' ', 1) into v_name from public.traveller_profiles where id = r.matched_traveller_id;
  perform public.notify(r.sender_id, 'photo_request', v_name || ' asked for ' || case when cardinality(v_missing) = 0 then 'more photos' else 'photos' end,
    case when cardinality(v_missing) = 0 or r.handover_mode <> 'direct' then 'Add photos of the ' || public.request_label(r) || ' so ' || v_name || ' can decide.'
      else 'Still without a photo: ' || left(array_to_string(v_missing, ', '), 200) || '. Add them so ' || v_name || ' can decide.' end,
    '/sender/requests/' || r.id || '?step=book', r.id);
end $$;

-- 4. Photos can be added until the drop-off; once accepted, only of items already on the list.
do $do$
declare v_def text := pg_get_functiondef('public.add_request_evidence(uuid,text,text,text)'::regprocedure); v_old text; v_new text;
begin
  v_old := '    if r.status not in (''submitted'', ''matched'', ''accepted_by_traveller'') then raise exception ''Photos can only be added before you pay''; end if;';
  v_new := '    if r.status not in (''submitted'', ''matched'', ''accepted_by_traveller'', ''paid'')
       or exists (select 1 from public.parcel_checks c where c.request_id = r.id and c.status <> ''awaiting_dropoff'') then
      raise exception ''Photos can only be added before the drop-off'';
    end if;
    if r.handover_mode = ''direct'' and r.status in (''accepted_by_traveller'', ''paid'')
       and not exists (select 1 from regexp_split_to_table(coalesce(r.item_description, ''''), ''\s*,\s*'') i where trim(i) <> '''' and trim(i) = trim(coalesce(p_note, ''''))) then
      raise exception ''You can only add photos of items on your list'';
    end if;';
  if position(v_old in v_def) = 0 then raise exception 'add_request_evidence has changed (1)'; end if;
  v_def := replace(v_def, v_old, v_new);
  v_old := substring(v_def from '  if p_kind = ''item_photo'' and r\.matched_traveller_id is not null and public\.item_photo_count\(p_request\) = 1 then.*?\n  end if;\n');
  if v_old is null then raise exception 'add_request_evidence has changed (2)'; end if;
  v_new := '  if p_kind = ''item_photo'' and r.matched_traveller_id is not null and r.status = ''matched'' then
    declare v_all boolean := cardinality(public.items_without_photo(p_request)) = 0; v_since timestamptz := r.photos_asked_at; v_title text;
    begin
      if v_since is null then
        if public.item_photo_count(p_request) = 1 and r.created_at < now() - interval ''10 minutes'' then v_title := ''Photos added''; end if;
      elsif v_all and not exists (select 1 from public.notifications where request_id = r.id and user_id = v_trav and title = ''All the photos are here'' and created_at >= v_since) then
        v_title := ''All the photos are here'';
      elsif not v_all and not exists (select 1 from public.notifications where request_id = r.id and user_id = v_trav and type = ''item_photos'' and created_at >= v_since) then
        v_title := ''Photos added'';
      end if;
      if v_title is not null then
        perform public.notify(v_trav, ''item_photos'', v_title,
          ''The sender added photos of the '' || public.request_label(r) || ''. Have a look before you accept.'',
          public.traveller_request_link(r.id, r.matched_traveller_id), r.id);
      end if;
    end;
  end if;
';
  execute replace(v_def, v_old, v_new);
end $do$;

-- 5. The day before the drop-off: remind the sender about items with no photo (once).
create or replace function public.photo_reminders()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare x record; n int := 0; v_missing text[];
begin
  for x in
    select r.id, r.sender_id, r.handover_mode from public.delivery_requests r
    where r.status = 'paid'
      and ((r.handover_mode = 'direct' and exists (select 1 from public.request_meetings m where m.request_id = r.id and m.leg = 'dropoff' and m.status = 'agreed'
              and m.meet_at between now() and now() + interval '24 hours'))
        or (r.handover_mode <> 'direct' and exists (select 1 from public.parcel_checks c where c.request_id = r.id and c.status = 'awaiting_dropoff'
              and c.dropoff_at between now() and now() + interval '24 hours')))
      and not exists (select 1 from public.notifications t where t.request_id = r.id and t.type = 'reminder_photos')
  loop
    v_missing := public.items_without_photo(x.id);
    if cardinality(v_missing) > 0 then
      perform public.notify(x.sender_id, 'reminder_photos', 'Add photos before the drop-off',
        case when x.handover_mode = 'direct' then 'Still without a photo: ' || left(array_to_string(v_missing, ', '), 200) || '. ' else 'Your parcel has no photos yet. ' end
        || 'Photos protect you if there is a disagreement.', '/sender/requests/' || x.id || case when x.handover_mode = 'direct' then '?step=handover' else '' end, x.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function public.items_without_photo(uuid), public.photo_reminders() from public, anon, authenticated;
revoke all on function public.ask_clearer_photo(uuid) from public, anon;
grant execute on function public.ask_clearer_photo(uuid) to authenticated;
select cron.schedule('eban-photo-reminders', '55 * * * *', 'select public.photo_reminders()');

-- 6. Taking an open request: accept it at once (as before), or hold it and ask for photos first.
drop function if exists public.claim_request(uuid, uuid);
create or replace function public.claim_request(p_request_id uuid, p_trip_id uuid, p_ask_photos boolean default false)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_trip public.trips%rowtype; v_tp public.traveller_profiles%rowtype; v_req public.delivery_requests%rowtype;
  v_price numeric; v_fixed boolean; v_ask boolean := coalesce(p_ask_photos, false);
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
         status = case when v_ask then 'matched' else 'accepted_by_traveller' end, agreed_price = v_price
   where id = v_req.id;
  insert into public.matches (request_id, traveller_id, match_score, status)
  values (v_req.id, v_trip.traveller_id, 100, case when v_ask then 'pending' else 'accepted' end);
  update public.trips set available_kg = available_kg - v_req.weight_kg where id = v_trip.id;
  if v_ask then perform public.ask_clearer_photo(v_req.id); end if;
end $$;
revoke all on function public.claim_request(uuid, uuid, boolean) from public, anon;
grant execute on function public.claim_request(uuid, uuid, boolean) to authenticated;

-- A new traveler starts fresh: an earlier traveler's question is not theirs.
create or replace function public.clear_photo_ask() returns trigger language plpgsql set search_path to 'public' as $$
begin
  new.photos_asked_at := null;
  return new;
end $$;
revoke all on function public.clear_photo_ask() from public, anon, authenticated;
create trigger clear_photo_ask before update of matched_traveller_id on public.delivery_requests
  for each row when (new.matched_traveller_id is distinct from old.matched_traveller_id) execute function public.clear_photo_ask();
