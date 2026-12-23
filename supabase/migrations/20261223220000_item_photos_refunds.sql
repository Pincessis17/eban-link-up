-- 1. Senders add 1-3 photos of the items. Travelers see them before accepting; EBAN compares at drop-off.
-- 2. Refund rules: what goes back to the sender depends on when and why a booking ends.
-- 3. The sender agrees to the refund policy before paying.

-- ================================================================ 1. item photos
alter table public.request_evidence drop constraint if exists request_evidence_kind_check;
alter table public.request_evidence add constraint request_evidence_kind_check check (kind = any (array[
  'payment_proof', 'handover_photo', 'delivery_photo', 'check_inside', 'check_items', 'check_sealed', 'arrival_photo', 'item_photo']));

-- Who may look at a request's item photos: the sender, the traveler asked, agents, admins,
-- and verified travelers while the request is open on the board (so they can decide before taking it).
create or replace function public.can_see_item_photos(p_request uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_request_party(p_request) or public.is_agent() or public.is_admin()
    or exists (
      select 1 from public.delivery_requests dr
      where dr.id = p_request and dr.status = 'submitted' and dr.matched_traveller_id is null
        and exists (select 1 from public.traveller_profiles me where me.user_id = auth.uid() and me.verification_status = 'approved'))
$$;
revoke all on function public.can_see_item_photos(uuid) from public, anon;
grant execute on function public.can_see_item_photos(uuid) to authenticated;

drop policy if exists request_evidence_item_photo_read on public.request_evidence;
create policy request_evidence_item_photo_read on public.request_evidence for select to authenticated
  using (kind = 'item_photo' and public.can_see_item_photos(request_id));

drop policy if exists request_evidence_item_photo_file on storage.objects;
create policy request_evidence_item_photo_file on storage.objects for select to authenticated
  using (bucket_id = 'request-evidence' and storage.filename(name) like 'item_photo-%'
         and public.can_see_item_photos(public.try_uuid((storage.foldername(name))[2])));

create or replace function public.item_photo_count(p_request uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.request_evidence where request_id = p_request and kind = 'item_photo'
$$;
revoke all on function public.item_photo_count(uuid) from public, anon;
grant execute on function public.item_photo_count(uuid) to authenticated;

create or replace function public.add_request_evidence(p_request uuid, p_kind text, p_path text, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $function$
declare r public.delivery_requests; v_trav uuid; v_id uuid;
begin
  select * into r from public.delivery_requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  v_trav := (select user_id from public.traveller_profiles where id = r.matched_traveller_id);
  if p_path is null or p_path not like auth.uid()::text || '/' || p_request::text || '/' || p_kind || '-%' then
    raise exception 'That file does not belong to this request';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'request-evidence' and name = p_path and owner_id = auth.uid()::text) then
    raise exception 'Upload the file first';
  end if;

  if p_kind = 'item_photo' then
    if auth.uid() <> r.sender_id then raise exception 'Only the sender can add photos of the items'; end if;
    if r.status not in ('submitted', 'matched', 'accepted_by_traveller') then raise exception 'Photos can only be added before you pay'; end if;
    if public.item_photo_count(p_request) >= 3 then raise exception 'You can add up to 3 photos'; end if;
  elsif p_kind = 'payment_proof' then
    if auth.uid() <> r.sender_id then raise exception 'Only the sender can add proof of payment'; end if;
    if r.status <> 'accepted_by_traveller' then raise exception 'This request is not waiting for payment'; end if;
  elsif p_kind = 'handover_photo' then
    if auth.uid() is distinct from v_trav then raise exception 'Only the traveler can add the collection photo'; end if;
    if r.status not in ('paid', 'dropped_off') then raise exception 'You can add the collection photo once the request is paid'; end if;
  elsif p_kind = 'delivery_photo' then
    if auth.uid() is distinct from v_trav then raise exception 'Only the traveler can add the delivery photo'; end if;
    if r.status not in ('handed_to_traveller', 'in_transit') then raise exception 'You can add the delivery photo once you have the parcel'; end if;
  elsif p_kind in ('check_inside', 'check_items', 'check_sealed') then
    if not public.is_agent() then raise exception 'Only EBAN agents can add check-in photos'; end if;
    if r.status not in ('paid', 'dropped_off') then raise exception 'This parcel is not waiting to be checked'; end if;
  elsif p_kind = 'arrival_photo' then
    if not public.is_agent() then raise exception 'Only EBAN agents can add the arrival photo'; end if;
    if r.status not in ('handed_to_traveller', 'in_transit') then raise exception 'This parcel is not on its way'; end if;
  else
    raise exception 'Unknown kind of file';
  end if;

  insert into public.request_evidence (request_id, kind, file_path, uploaded_by, note)
  values (p_request, p_kind, p_path, auth.uid(), nullif(trim(p_note), ''))
  returning id into v_id;
  if p_kind = 'item_photo' and r.matched_traveller_id is not null and public.item_photo_count(p_request) = 1 then
    perform public.notify(v_trav, 'item_photos', 'Photos added',
      'The sender added photos of the ' || public.request_label(r) || '. Have a look before you accept.',
      public.traveller_request_link(r.id, r.matched_traveller_id), r.id);
  end if;
  return v_id;
end $function$;

-- No EBAN-checked parcel can be accepted or taken until the sender has added a photo.
create or replace function public.guard_item_photos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'accepted_by_traveller' and old.status is distinct from 'accepted_by_traveller'
     and coalesce(new.handover_mode, 'eban_checked') = 'eban_checked'
     and public.item_photo_count(new.id) = 0 then
    raise exception 'The sender hasn''t added photos of the items yet. You can accept once they do';
  end if;
  return new;
end $$;
drop trigger if exists guard_item_photos on public.delivery_requests;
create trigger guard_item_photos before update of status on public.delivery_requests
  for each row execute function public.guard_item_photos();

-- The board only shows parcels with photos, with how many there are.
drop function if exists public.browse_open_requests();
create function public.browse_open_requests()
returns table(id uuid, origin_country text, origin_city text, destination_country text, destination_city text, item_type text,
  item_description text, weight_kg numeric, item_value numeric, urgency_level text, preferred_date date, special_handling_flags text[],
  offered_price numeric, created_at timestamptz, agreed_price numeric, handover_mode text, photo_count integer)
language sql stable security definer set search_path = public as $$
  select dr.id, dr.origin_country, dr.origin_city, dr.destination_country, dr.destination_city,
         dr.item_type, dr.item_description, dr.weight_kg, dr.item_value, dr.urgency_level, dr.preferred_date,
         dr.special_handling_flags, dr.offered_price, dr.created_at, dr.agreed_price, dr.handover_mode,
         public.item_photo_count(dr.id)
  from public.delivery_requests dr
  where dr.status = 'submitted' and dr.matched_traveller_id is null and dr.sender_id <> auth.uid()
    and (dr.preferred_date is null or dr.preferred_date >= current_date)
    and exists (select 1 from public.traveller_profiles me where me.user_id = auth.uid())
    and public.item_photo_count(dr.id) > 0
  order by dr.created_at desc;
$$;
revoke all on function public.browse_open_requests() from public, anon;
grant execute on function public.browse_open_requests() to authenticated;

-- ================================================================ 2. refunds
alter table public.payments add column if not exists refund_amount numeric(10,2);
alter table public.payments add column if not exists refund_reason text;

-- When the sender cancels after paying (before drop-off) they get the traveler's part plus $5 back;
-- EBAN keeps the rest. Never more than they paid.
create or replace function public.cancel_refund_amount(p_traveler numeric, p_total numeric) returns numeric
language sql immutable as $$ select least(coalesce(p_traveler, 0) + 5, coalesce(p_total, 0)) $$;

-- Sender cancels. Before paying: nothing to refund. After paying but before drop-off: refund minus the fee.
create or replace function public.cancel_request(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_req public.delivery_requests%rowtype; v_pay public.payments%rowtype; v_check text; v_back numeric;
begin
  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.sender_id <> auth.uid() then raise exception 'Request not found'; end if;
  select * into v_pay from public.payments where request_id = v_req.id for update;
  select status into v_check from public.parcel_checks where request_id = v_req.id;

  if v_pay.id is null then
    if v_req.status not in ('submitted', 'matched', 'accepted_by_traveller') then
      raise exception 'This request can no longer be cancelled. Report an issue instead.';
    end if;
  else
    if v_pay.status not in ('pending', 'paid', 'held') or v_req.status not in ('accepted_by_traveller', 'paid')
       or coalesce(v_check, 'awaiting_dropoff') <> 'awaiting_dropoff' then
      raise exception 'EBAN already has your parcel, so it can''t be cancelled here. Message your EBAN agent.';
    end if;
    v_back := public.cancel_refund_amount(v_req.agreed_price, v_pay.amount);
    update public.payments set refund_amount = v_back, refund_reason = 'Sender cancelled after paying: traveler''s part + $5' where id = v_pay.id;
    perform public.notify_admins('refund_needed', 'Refund needed',
      'The sender cancelled a paid ' || public.request_label(v_req) || '. Refund $' || to_char(v_back, 'FM999990.00') || ' (paid $'
      || to_char(v_pay.amount, 'FM999990.00') || ', traveler''s part + $5).', '/admin/payments', v_req.id);
    perform public.notify(v_req.sender_id, 'refunded', 'Booking cancelled',
      'EBAN will send back $' || to_char(v_back, 'FM999990.00') || ': the traveler''s part plus $5.', '/sender/requests/' || v_req.id, v_req.id);
    if v_check is not null then
      update public.parcel_checks set status = 'refused', refused_reason = 'Cancelled by the sender' where request_id = v_req.id;
    end if;
  end if;

  if v_req.trip_id is not null and v_req.status in ('matched', 'accepted_by_traveller', 'paid') then
    update public.trips set available_kg = least(capacity_kg, available_kg + v_req.weight_kg) where id = v_req.trip_id;
  end if;
  update public.matches set status = 'rejected' where request_id = v_req.id and status in ('pending', 'accepted');
  update public.delivery_requests set status = 'cancelled' where id = v_req.id;
  if v_req.matched_traveller_id is not null and v_req.status in ('accepted_by_traveller', 'paid') then
    perform public.notify(public.traveller_user(v_req.matched_traveller_id), 'request_cancelled', 'A booking was cancelled',
      'The sender cancelled the ' || public.request_label(v_req) || '. Your space is free again.',
      public.traveller_request_link(v_req.id, v_req.matched_traveller_id), v_req.id);
  end if;
end $$;
revoke all on function public.cancel_request(uuid) from public, anon;
grant execute on function public.cancel_request(uuid) to authenticated;

-- EBAN refuses at drop-off: the sender gets the traveler's part back; EBAN keeps its part (the check was done).
create or replace function public.agent_refuse(p_request uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $function$
declare r public.delivery_requests; c public.parcel_checks; v_pay public.payments; v_back numeric;
begin
  if not public.is_agent() then raise exception 'EBAN agents only'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why'; end if;
  select * into r from public.delivery_requests where id = p_request for update;
  select * into c from public.parcel_checks where request_id = p_request for update;
  if c.request_id is null or c.status not in ('awaiting_dropoff', 'checked') then raise exception 'This parcel can''t be refused now'; end if;
  update public.parcel_checks set status = 'refused', refused_reason = trim(p_reason), checked_by = auth.uid(), checked_at = now()
   where request_id = p_request;
  if r.trip_id is not null then
    update public.trips set available_kg = least(capacity_kg, available_kg + r.weight_kg) where id = r.trip_id;
  end if;
  update public.matches set status = 'rejected' where request_id = r.id and status in ('pending', 'accepted');
  update public.delivery_requests set status = 'cancelled' where id = r.id;
  select * into v_pay from public.payments where request_id = r.id for update;
  if v_pay.id is not null then
    v_back := least(coalesce(r.agreed_price, 0), v_pay.amount);
    update public.payments set refund_amount = v_back, refund_reason = 'Refused at drop-off: ' || trim(p_reason) where id = v_pay.id;
  end if;
  perform public.notify(r.sender_id, 'eban_refused', 'EBAN couldn''t take your parcel',
    'Reason: ' || trim(p_reason) || '. EBAN sends back the traveler''s part'
    || coalesce(' ($' || to_char(v_back, 'FM999990.00') || ')', '') || ' and keeps its part for the check.', '/sender/requests/' || r.id, r.id);
  if r.matched_traveller_id is not null then
    perform public.notify(public.traveller_user(r.matched_traveller_id), 'eban_refused', 'A parcel was cancelled',
      'EBAN didn''t accept the ' || public.request_label(r) || ', so you won''t carry it. Your space is free again.',
      public.traveller_request_link(r.id, r.matched_traveller_id), r.id);
  end if;
  perform public.notify_admins('refund_needed', 'Refund needed',
    'EBAN refused a paid ' || public.request_label(r) || ' at drop-off (' || trim(p_reason) || '). Refund $'
    || coalesce(to_char(v_back, 'FM999990.00'), '0') || ' to the sender.', '/admin/payments', r.id);
end $function$;

-- Admin marks the refund as sent. Uses the amount the rules set; otherwise everything is refunded
-- (traveler or EBAN cancelled, or a dispute decided for the sender).
create or replace function public.admin_refund_payment(p_request_id uuid)
returns void language plpgsql security definer set search_path = public as $function$
begin
  if not public.is_admin() then raise exception 'Only admins can refund payments'; end if;
  if not exists (select 1 from public.delivery_requests where id = p_request_id and status = 'cancelled') then
    raise exception 'Only cancelled requests can be refunded here. Use Disputes for the others.';
  end if;
  update public.payments set status = 'refunded', refund_amount = coalesce(refund_amount, amount),
         refund_reason = coalesce(refund_reason, 'Full refund')
   where request_id = p_request_id and status in ('pending', 'paid', 'held');
  if not found then raise exception 'There is no payment to refund on this request'; end if;
end;
$function$;

-- ================================================================ 3. agreeing before paying
alter table public.delivery_requests add column if not exists refund_terms_accepted_at timestamptz;

create or replace function public.accept_refund_terms(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.delivery_requests set refund_terms_accepted_at = coalesce(refund_terms_accepted_at, now())
   where id = p_request and sender_id = auth.uid();
  if not found then raise exception 'Request not found'; end if;
end $$;
revoke all on function public.accept_refund_terms(uuid) from public, anon;
grant execute on function public.accept_refund_terms(uuid) to authenticated;

create or replace function public.guard_refund_terms() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.delivery_requests where id = new.request_id and refund_terms_accepted_at is not null) then
    raise exception 'Please agree to EBAN''s refund policy first';
  end if;
  return new;
end $$;
drop trigger if exists guard_refund_terms on public.payments;
create trigger guard_refund_terms before insert on public.payments
  for each row execute function public.guard_refund_terms();
