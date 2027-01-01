-- A traveler refuses a parcel with no agent at the drop-off, and it's the sender's doing (not what was listed, not allowed,
-- or they couldn't check it): the traveler gets $5 for the wasted trip, EBAN keeps its fee, the sender gets the rest back.
-- Only from the day of the agreed drop-off. Any other reason, or stepping back earlier, is still a full refund.
create or replace function public.traveler_withdraw(p_request_id uuid, p_reason text, p_note text default null)
returns text language plpgsql security definer set search_path to 'public' as $$
declare
  v_req public.delivery_requests%rowtype;
  v_pay public.payments%rowtype;
  v_name text;
  v_paid boolean;
  v_label text;
  v_met boolean;
  v_trip numeric := 5;
  v_back numeric;
begin
  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.matched_traveller_id is null
     or public.traveller_user(v_req.matched_traveller_id) is distinct from auth.uid() then
    raise exception 'Request not found';
  end if;
  if v_req.status not in ('accepted_by_traveller', 'paid', 'dropped_off') then
    raise exception 'You can only step back before you collect the parcel. If you already have it, report an issue instead.';
  end if;
  if p_reason is null or p_reason not in ('not_as_described', 'cant_check', 'not_allowed', 'plans_changed', 'other') then
    raise exception 'Choose a reason';
  end if;
  if p_reason = 'other' and length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'Tell us briefly why';
  end if;

  select * into v_pay from public.payments where request_id = v_req.id for update;
  v_paid := v_pay.id is not null;
  v_met := v_paid and v_req.handover_mode = 'direct' and v_req.status in ('paid', 'dropped_off')
    and p_reason in ('not_as_described', 'cant_check', 'not_allowed')
    and exists (select 1 from public.request_meetings m
                where m.request_id = v_req.id and m.leg = 'dropoff' and m.status = 'agreed'
                  and (now() at time zone public.meeting_tz('dropoff'))::date >= (m.meet_at at time zone public.meeting_tz('dropoff'))::date);
  if v_met and length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'Say what was wrong with the parcel';
  end if;

  insert into public.traveler_withdrawals (request_id, traveller_id, reason, note, was_paid)
  values (v_req.id, v_req.matched_traveller_id, p_reason, nullif(trim(p_note), ''), v_paid);

  if v_req.trip_id is not null then
    update public.trips set available_kg = least(capacity_kg, available_kg + v_req.weight_kg) where id = v_req.trip_id;
  end if;
  update public.matches set status = 'rejected' where request_id = v_req.id and status in ('pending', 'accepted');

  select split_part(coalesce(nullif(name, ''), 'Your traveler'), ' ', 1) into v_name
    from public.traveller_profiles where id = v_req.matched_traveller_id;
  v_label := public.withdraw_label(p_reason);

  if v_met then
    v_back := greatest(v_pay.amount - v_trip - coalesce(v_pay.service_fee, 0), 0);
    update public.payments set refund_amount = v_back,
           refund_reason = 'Refused at the drop-off by the traveler: ' || trim(p_note) where id = v_pay.id;
    insert into public.payouts (traveller_id, request_id, amount, status)
    values (v_req.matched_traveller_id, v_req.id, v_trip, 'pending') on conflict (request_id) do nothing;
    update public.delivery_requests set status = 'cancelled' where id = v_req.id;
    perform public.notify(v_req.sender_id, 'traveler_withdrew', v_name || ' didn''t take your parcel',
      'Reason: ' || v_label || '. EBAN will send back $' || to_char(v_back, 'FM999990.00') || ' of the $' || to_char(v_pay.amount, 'FM999990.00')
      || ' you paid. The rest pays ' || v_name || ' for the wasted trip and covers EBAN''s fee. If this is wrong, contact EBAN.',
      '/sender/requests/' || v_req.id, v_req.id);
    perform public.notify_admins('refund_needed', 'Refund needed',
      'A traveler refused a ' || public.request_label(v_req) || ' at the drop-off (' || v_label || ': ' || trim(p_note) || '). Refund the sender $'
      || to_char(v_back, 'FM999990.00') || ' and pay the traveler $' || to_char(v_trip, 'FM999990.00') || '.', '/admin/payments', v_req.id);
    return 'trip_paid';
  elsif v_paid then
    update public.delivery_requests set status = 'cancelled' where id = v_req.id;
    perform public.notify(v_req.sender_id, 'traveler_withdrew', v_name || ' can''t carry your parcel',
      v_name || ' stepped back because ' || v_label || '. EBAN will refund your payment. You can post the request again.',
      '/sender/requests/' || v_req.id, v_req.id);
    perform public.notify_admins('refund_needed', 'Refund needed',
      'A traveler stepped back from a paid ' || public.request_label(v_req) || ' (' || v_label || '). Refund the sender.',
      '/admin/payments', v_req.id);
    return 'refund';
  else
    update public.delivery_requests
       set matched_traveller_id = null, trip_id = null, agreed_price = null, status = 'submitted'
     where id = v_req.id;
    perform public.notify(v_req.sender_id, 'traveler_withdrew', v_name || ' can''t carry your parcel',
      v_name || ' stepped back because ' || v_label || '. Your request is back on the board for other travelers.',
      '/sender/requests/' || v_req.id, v_req.id);
    return 'reopened';
  end if;
end $$;
