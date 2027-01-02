-- Senders pay in Mauritian rupees for now. Each payment keeps the rupee rate it was made at, so a refund uses the same rate.
alter table public.payments add column if not exists mur_rate numeric;
create or replace function public.set_payment_rate() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  new.mur_rate := (select nullif(fx->>'MUR', '')::numeric from public.platform_settings where id);
  return new;
end $$;
revoke all on function public.set_payment_rate() from public, anon, authenticated;
drop trigger if exists set_payment_rate on public.payments;
create trigger set_payment_rate before insert on public.payments for each row execute function public.set_payment_rate();
