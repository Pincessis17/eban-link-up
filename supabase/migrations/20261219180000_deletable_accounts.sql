-- 16: Accounts with payment history can be deleted.
-- Before: payments, payouts, extra bags, ratings and disputes pointed at a person with no delete rule,
-- so deleting that person (in the app or in Supabase > Authentication) failed.
-- Now: money records and disputes stay, with the person removed from them (set to empty);
-- ratings given or received by a deleted person are deleted with them.
-- Deleting a sender still deletes their parcels (and those parcels' payments), as before.

alter table public.payments     alter column sender_id    drop not null;
alter table public.payouts      alter column traveller_id drop not null;
alter table public.extra_bags   alter column sender_id    drop not null;
alter table public.extra_bags   alter column traveller_id drop not null;
alter table public.disputes     alter column raised_by    drop not null;

do $$
declare r record;
begin
  for r in
    select c.conname, c.conrelid::regclass as tbl, a.attname as col, c.confrelid::regclass as ref
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f'
       and (c.conrelid::regclass::text, a.attname) in (
         ('payments', 'sender_id'), ('payouts', 'traveller_id'),
         ('extra_bags', 'sender_id'), ('extra_bags', 'traveller_id'),
         ('disputes', 'raised_by'), ('ratings', 'from_user_id'), ('ratings', 'to_user_id'))
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format('alter table %s add constraint %I foreign key (%I) references %s(id) on delete %s',
      r.tbl, r.conname, r.col, r.ref,
      case when r.tbl::text = 'ratings' then 'cascade' else 'set null' end);
  end loop;
end $$;

-- In the app: a traveler with payout history can now be deleted, but not while EBAN still owes them money
-- or a parcel is on its way.
create or replace function public.admin_delete_traveller(p_traveller_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_owed numeric;
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete travelers';
  end if;

  select sum(amount) into v_owed from payouts
   where traveller_id = p_traveller_id and status in ('pending', 'processing');
  if v_owed is not null then
    raise exception 'EBAN still owes this traveler $%. On the Payouts page, mark it paid or failed first', to_char(v_owed, 'FM999990.00');
  end if;

  if exists (
    select 1 from delivery_requests
    where matched_traveller_id = p_traveller_id
      and status in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit')
  ) then
    raise exception 'This traveler has a delivery in progress and cannot be deleted';
  end if;

  update delivery_requests
     set matched_traveller_id = null, status = 'submitted'
   where matched_traveller_id = p_traveller_id
     and status in ('matched', 'accepted_by_traveller');

  update delivery_requests
     set matched_traveller_id = null
   where matched_traveller_id = p_traveller_id;

  delete from traveller_profiles where id = p_traveller_id;
end;
$$;

-- Parcels keep their history when their traveler is deleted (the traveler is removed from them).
do $$
declare r record;
begin
  for r in
    select c.conname from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.conrelid = 'public.delivery_requests'::regclass and a.attname = 'matched_traveller_id'
  loop
    execute format('alter table public.delivery_requests drop constraint %I', r.conname);
    execute format('alter table public.delivery_requests add constraint %I foreign key (matched_traveller_id) references public.traveller_profiles(id) on delete set null', r.conname);
  end loop;
end $$;
