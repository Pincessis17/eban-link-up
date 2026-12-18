-- 15: Bargaining. The traveler enters a new price for a parcel; the sender accepts or declines it.
-- Only before payment. The accepted price becomes delivery_requests.agreed_price, so the pay screen,
-- the payment, the payout and the fee all follow it with no other change.

create table if not exists public.price_changes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  traveller_id uuid not null references public.traveller_profiles(id) on delete cascade,
  old_price numeric(10,2) not null,
  new_price numeric(10,2) not null check (new_price > 0 and new_price <= 10000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'replaced')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists price_changes_request_idx on public.price_changes (request_id, created_at desc);
-- At most one price waiting for an answer per parcel.
create unique index if not exists price_changes_one_pending on public.price_changes (request_id) where status = 'pending';

alter table public.price_changes enable row level security;

-- The sender, the traveler and admins can see a parcel's price changes. Writes only go through the functions below.
drop policy if exists price_changes_read on public.price_changes;
create policy price_changes_read on public.price_changes for select to authenticated using (
  public.is_admin()
  or exists (
    select 1 from public.delivery_requests r
    where r.id = price_changes.request_id
      and (r.sender_id = auth.uid()
           or exists (select 1 from public.traveller_profiles tp where tp.id = r.matched_traveller_id and tp.user_id = auth.uid()))
  )
);
revoke insert, update, delete on public.price_changes from anon, authenticated;
grant select on public.price_changes to authenticated;

-- Traveler: suggest a new price.
create or replace function public.propose_price(p_request_id uuid, p_price numeric)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_req public.delivery_requests%rowtype;
  v_old numeric;
  v_new numeric := round(coalesce(p_price, 0), 2);
  v_id uuid;
begin
  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.matched_traveller_id is null
     or public.traveller_user(v_req.matched_traveller_id) is distinct from auth.uid() then
    raise exception 'Only the traveler on this parcel can change its price';
  end if;
  if v_req.status not in ('matched', 'accepted_by_traveller')
     or exists (select 1 from public.payments where request_id = v_req.id) then
    raise exception 'The price is locked once the sender has paid';
  end if;
  if v_new <= 0 or v_new > 10000 then raise exception 'Enter a price between $1 and $10,000'; end if;
  v_old := coalesce(v_req.agreed_price, v_req.offered_price, 0);
  if v_new = v_old then raise exception 'That''s already the price'; end if;

  update public.price_changes set status = 'replaced', decided_at = now()
   where request_id = v_req.id and status = 'pending';
  insert into public.price_changes (request_id, traveller_id, old_price, new_price)
  values (v_req.id, v_req.matched_traveller_id, v_old, v_new)
  returning id into v_id;

  perform public.notify(v_req.sender_id, 'price_change', 'New price from your traveler',
    'Your traveler changed the price for the ' || public.request_label(v_req) || ' to $' || to_char(v_new, 'FM999990.00')
      || '. Accept it before you pay.', '/sender/requests/' || v_req.id, v_req.id);
  return v_id;
end;
$$;

-- Sender: accept or decline it.
create or replace function public.respond_price(p_change_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c public.price_changes%rowtype;
  v_req public.delivery_requests%rowtype;
begin
  select * into v_c from public.price_changes where id = p_change_id for update;
  if not found then raise exception 'Price change not found'; end if;
  select * into v_req from public.delivery_requests where id = v_c.request_id for update;
  if v_req.sender_id is distinct from auth.uid() then raise exception 'Only the sender can answer this'; end if;
  if v_c.status <> 'pending' then raise exception 'This price has already been answered or replaced'; end if;
  if v_req.matched_traveller_id is distinct from v_c.traveller_id
     or exists (select 1 from public.payments where request_id = v_req.id) then
    update public.price_changes set status = 'replaced', decided_at = now() where id = v_c.id;
    raise exception 'This price no longer applies';
  end if;

  update public.price_changes set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now()
   where id = v_c.id;
  if p_accept then
    update public.delivery_requests set agreed_price = v_c.new_price where id = v_req.id;
  end if;

  perform public.notify(public.traveller_user(v_c.traveller_id), 'price_change',
    case when p_accept then 'New price accepted' else 'New price declined' end,
    case when p_accept
      then 'The sender accepted $' || to_char(v_c.new_price, 'FM999990.00') || ' for the ' || public.request_label(v_req) || '.'
      else 'The sender kept the old price of $' || to_char(v_c.old_price, 'FM999990.00') || ' for the ' || public.request_label(v_req) || '. You can keep talking in the chat.'
    end,
    public.traveller_request_link(v_req.id, v_c.traveller_id), v_req.id);
end;
$$;

revoke all on function public.propose_price(uuid, numeric) from public, anon;
revoke all on function public.respond_price(uuid, boolean) from public, anon;
grant execute on function public.propose_price(uuid, numeric) to authenticated;
grant execute on function public.respond_price(uuid, boolean) to authenticated;

-- Paying while a new price is waiting would pay the old one: ask the sender to answer first.
create or replace function public.report_payment_sent(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_req public.delivery_requests%rowtype;
  v_amount numeric;
  v_fee numeric;
begin
  select * into v_req from public.delivery_requests where id = p_request_id for update;
  if not found or v_req.sender_id <> auth.uid() then raise exception 'Request not found'; end if;
  if v_req.status <> 'accepted_by_traveller' or v_req.matched_traveller_id is null then
    raise exception 'The traveler must accept before you can pay';
  end if;
  if exists (select 1 from public.price_changes where request_id = v_req.id and status = 'pending') then
    raise exception 'Your traveler suggested a new price. Accept or decline it first';
  end if;
  if not public.has_evidence(v_req.id, 'payment_proof') then
    raise exception 'Please attach a screenshot or receipt of your payment first';
  end if;
  v_amount := coalesce(
    v_req.agreed_price, v_req.offered_price,
    (select total_price from public.pricing_breakdowns where request_id = v_req.id)
  );
  if v_amount is null or v_amount <= 0 then raise exception 'No price has been agreed yet'; end if;
  if exists (select 1 from public.payments where request_id = v_req.id) then
    raise exception 'A payment has already been reported for this request';
  end if;
  v_fee := coalesce(public.service_fee_for(v_amount), 0);
  insert into public.payments (request_id, sender_id, amount, service_fee, status)
  values (v_req.id, v_req.sender_id, v_amount + v_fee, v_fee, 'pending');
  update public.delivery_requests set agreed_price = v_amount where id = v_req.id;
end;
$$;
