-- 1. "Can't take this parcel": a traveler can step back after accepting, as long as they haven't
--    collected the parcel yet. They must say why.
--      * Not paid yet  -> the request goes back on the open board for other travelers.
--      * Paid (or payment reported) -> the request is cancelled and EBAN admins are told to refund
--        the sender, using the normal refund step (which notifies the sender).
-- 2. When an admin says a payment wasn't received, they give a reason, and the sender sees it.
-- Safe to run more than once.

-- ---------------------------------------------------------------- 1. traveler steps back
create table if not exists public.traveler_withdrawals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  traveller_id uuid not null references public.traveller_profiles(id) on delete cascade,
  reason text not null check (reason in ('not_as_described', 'cant_check', 'not_allowed', 'plans_changed', 'other')),
  note text check (note is null or length(note) <= 500),
  was_paid boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists traveler_withdrawals_request_idx on public.traveler_withdrawals (request_id);
create index if not exists traveler_withdrawals_traveller_idx on public.traveler_withdrawals (traveller_id);
alter table public.traveler_withdrawals enable row level security;
revoke all on public.traveler_withdrawals from anon, authenticated;
-- Admins can read them (for spotting travelers who often step back). Writes only go through the function.
drop policy if exists traveler_withdrawals_admin on public.traveler_withdrawals;
create policy traveler_withdrawals_admin on public.traveler_withdrawals for select to authenticated using (public.is_admin());
-- The sender of the request sees why the traveler stepped back (the traveler is told this in the app).
drop policy if exists traveler_withdrawals_sender on public.traveler_withdrawals;
create policy traveler_withdrawals_sender on public.traveler_withdrawals for select to authenticated
  using (exists (select 1 from public.delivery_requests r where r.id = request_id and r.sender_id = (select auth.uid())));
grant select on public.traveler_withdrawals to authenticated;

create or replace function public.withdraw_label(p_reason text)
returns text language sql immutable
as $$
  select case p_reason
    when 'not_as_described' then 'the parcel isn''t what was described'
    when 'cant_check' then 'they couldn''t check what''s inside'
    when 'not_allowed' then 'it contains something they can''t carry'
    when 'plans_changed' then 'their travel plans changed'
    else 'they can''t carry it' end
$$;

create or replace function public.traveler_withdraw(p_request_id uuid, p_reason text, p_note text default null)
returns text language plpgsql security definer set search_path = public
as $function$
declare
  v_req public.delivery_requests%rowtype;
  v_name text;
  v_paid boolean;
  v_label text;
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

  v_paid := exists (select 1 from public.payments where request_id = v_req.id);
  insert into public.traveler_withdrawals (request_id, traveller_id, reason, note, was_paid)
  values (v_req.id, v_req.matched_traveller_id, p_reason, nullif(trim(p_note), ''), v_paid);

  if v_req.trip_id is not null then
    update public.trips set available_kg = least(capacity_kg, available_kg + v_req.weight_kg) where id = v_req.trip_id;
  end if;
  update public.matches set status = 'rejected' where request_id = v_req.id and status in ('pending', 'accepted');

  select split_part(coalesce(nullif(name, ''), 'Your traveler'), ' ', 1) into v_name
    from public.traveller_profiles where id = v_req.matched_traveller_id;
  v_label := public.withdraw_label(p_reason);

  if v_paid then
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
end;
$function$;
revoke all on function public.traveler_withdraw(uuid, text, text) from public, anon;
grant execute on function public.traveler_withdraw(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- 2. why a payment wasn't accepted
create table if not exists public.payment_rejections (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  reason text not null check (length(reason) between 3 and 500),
  created_at timestamptz not null default now()
);
create index if not exists payment_rejections_request_idx on public.payment_rejections (request_id, created_at desc);
alter table public.payment_rejections enable row level security;
revoke all on public.payment_rejections from anon, authenticated;
drop policy if exists payment_rejections_select on public.payment_rejections;
create policy payment_rejections_select on public.payment_rejections for select to authenticated
  using (public.is_admin() or exists (select 1 from public.delivery_requests r where r.id = request_id and r.sender_id = (select auth.uid())));
grant select on public.payment_rejections to authenticated;

drop function if exists public.admin_reject_payment(uuid);
create or replace function public.admin_reject_payment(p_request_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public
as $function$
declare v_req public.delivery_requests%rowtype; v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not public.is_admin() then raise exception 'Only admins can reject payments'; end if;
  if v_reason is null or length(v_reason) < 3 then raise exception 'Say why the payment wasn''t accepted'; end if;
  delete from public.payments where request_id = p_request_id and status = 'pending';
  if not found then raise exception 'No pending payment for this request'; end if;
  insert into public.payment_rejections (request_id, reason) values (p_request_id, left(v_reason, 500));
  select * into v_req from public.delivery_requests where id = p_request_id;
  perform public.notify(v_req.sender_id, 'payment_rejected', 'Payment not confirmed',
    'EBAN couldn''t confirm your payment: ' || left(v_reason, 300) || ' Please check and send your proof again.',
    '/sender/requests/' || p_request_id, p_request_id);
end;
$function$;
revoke all on function public.admin_reject_payment(uuid, text) from public, anon;
grant execute on function public.admin_reject_payment(uuid, text) to authenticated;

-- ---------------------------------------------------------------- refunding a cancelled, paid request
-- Marks the payment refunded once the admin has sent the money back by hand; the sender is notified
-- by the existing payment trigger ("Refund sent").
create or replace function public.admin_refund_payment(p_request_id uuid)
returns void language plpgsql security definer set search_path = public
as $function$
begin
  if not public.is_admin() then raise exception 'Only admins can refund payments'; end if;
  if not exists (select 1 from public.delivery_requests where id = p_request_id and status = 'cancelled') then
    raise exception 'Only cancelled requests can be refunded here. Use Disputes for the others.';
  end if;
  update public.payments set status = 'refunded' where request_id = p_request_id and status in ('pending', 'paid', 'held');
  if not found then raise exception 'There is no payment to refund on this request'; end if;
end;
$function$;
revoke all on function public.admin_refund_payment(uuid) from public, anon;
grant execute on function public.admin_refund_payment(uuid) to authenticated;
