-- Reminders for EBAN admins so payments never sit waiting:
--  * a sender reported a payment more than 6 hours ago and nobody has confirmed it yet;
--  * a traveler has been owed a payout for more than 24 hours.
-- At most one reminder per request every 12 hours. Runs every hour.
-- Safe to run more than once.
create or replace function public.admin_payment_reminders()
returns integer language plpgsql security definer set search_path = public
as $function$
declare r record; n integer := 0;
begin
  for r in
    select p.request_id, p.amount from public.payments p
    where p.status = 'pending' and p.created_at < now() - interval '6 hours'
      and not exists (select 1 from public.notifications x where x.request_id = p.request_id
                      and x.type = 'reminder_payment_check' and x.created_at > now() - interval '12 hours')
  loop
    perform public.notify_admins('reminder_payment_check', 'Payment waiting to be checked',
      'A sender reported paying ' || coalesce(r.amount::text, '') || ' over 6 hours ago. Check it and confirm or reject it.',
      '/admin/payments', r.request_id);
    n := n + 1;
  end loop;

  for r in
    select po.request_id, po.amount from public.payouts po
    where po.status in ('pending', 'processing') and po.created_at < now() - interval '24 hours'
      and not exists (select 1 from public.notifications x where x.request_id = po.request_id
                      and x.type = 'reminder_payout' and x.created_at > now() - interval '12 hours')
  loop
    perform public.notify_admins('reminder_payout', 'Traveler waiting to be paid',
      'A traveler has been owed ' || coalesce(r.amount::text, '') || ' for over a day. Send it and mark it paid.',
      '/admin/payouts', r.request_id);
    n := n + 1;
  end loop;
  return n;
end;
$function$;
revoke all on function public.admin_payment_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'eban-admin-payment-reminders';
    perform cron.schedule('eban-admin-payment-reminders', '35 * * * *', 'select public.admin_payment_reminders()');
  end if;
end $$;
