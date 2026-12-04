-- In-app voice calls between the sender and the matched traveller of a request.
--  * Audio goes directly between the two phones (WebRTC). The database only keeps the call
--    record and passes the short setup messages ("signals") between the phones.
--  * Only the two people on the request can call each other, and only once the payment is held.
--  * Ringing: the database creates a "call" notification, which reaches a locked phone as a push.
--    The caller's app rings again every few seconds; when the call ends, those are cleared and a
--    "Missed call" notification is left if nobody answered.
-- Safe to run more than once.

-- ---------------------------------------------------------------- tables
create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  caller_id uuid not null references auth.users(id) on delete cascade,
  callee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'ringing' check (status in ('ringing', 'active', 'ended', 'missed', 'declined', 'failed')),
  ring_count integer not null default 1,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz
);
create index if not exists calls_request_idx on public.calls (request_id, created_at desc);
create index if not exists calls_callee_idx on public.calls (callee_id, created_at desc);

create table if not exists public.call_signals (
  id bigint generated always as identity primary key,
  call_id uuid not null references public.calls(id) on delete cascade,
  from_user uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('offer', 'answer', 'candidate')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists call_signals_call_idx on public.call_signals (call_id, id);

alter table public.calls enable row level security;
alter table public.call_signals enable row level security;

-- The two people on a call can see it. Changes only go through the functions below.
drop policy if exists calls_select on public.calls;
create policy calls_select on public.calls for select to authenticated
  using ((select auth.uid()) in (caller_id, callee_id));
revoke all on public.calls from anon, authenticated;
grant select on public.calls to authenticated;

-- Setup messages: each person may read the call's messages and add their own while it is live.
drop policy if exists call_signals_select on public.call_signals;
create policy call_signals_select on public.call_signals for select to authenticated
  using (exists (select 1 from public.calls c where c.id = call_id and (select auth.uid()) in (c.caller_id, c.callee_id)));
drop policy if exists call_signals_insert on public.call_signals;
create policy call_signals_insert on public.call_signals for insert to authenticated
  with check (
    from_user = (select auth.uid())
    and octet_length(payload::text) < 20000
    and exists (select 1 from public.calls c where c.id = call_id
                and (select auth.uid()) in (c.caller_id, c.callee_id)
                and c.status in ('ringing', 'active'))
  );
revoke all on public.call_signals from anon, authenticated;
grant select, insert on public.call_signals to authenticated;

-- Live: the apps listen for new calls and new setup messages.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'calls') then
      alter publication supabase_realtime add table public.calls;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'call_signals') then
      alter publication supabase_realtime add table public.call_signals;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------- helpers
-- Who is on the other side of a request for this person, and the link they open it with.
create or replace function public.call_party(p_request_id uuid, p_user uuid,
  out other_user uuid, out other_name text, out my_name text, out other_link text)
language plpgsql stable security definer set search_path = public
as $function$
declare v_req public.delivery_requests%rowtype; v_traveller uuid;
begin
  select * into v_req from public.delivery_requests where id = p_request_id;
  if not found or v_req.matched_traveller_id is null then return; end if;
  v_traveller := public.traveller_user(v_req.matched_traveller_id);
  if p_user = v_req.sender_id then
    other_user := v_traveller;
    other_link := public.traveller_request_link(p_request_id, v_req.matched_traveller_id);
  elsif p_user = v_traveller then
    other_user := v_req.sender_id;
    other_link := '/sender/requests/' || p_request_id;
  else
    return;
  end if;
  select split_part(coalesce(nullif(full_name, ''), 'Someone'), ' ', 1) into my_name from public.profiles where id = p_user;
  select split_part(coalesce(nullif(full_name, ''), 'Someone'), ' ', 1) into other_name from public.profiles where id = other_user;
end;
$function$;
revoke all on function public.call_party(uuid, uuid) from public, anon, authenticated;

-- Calls are open once the payment is held, until the parcel is delivered (and during a dispute).
create or replace function public.calls_open(p_request_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.delivery_requests r where r.id = p_request_id
    and r.status in ('paid', 'dropped_off', 'handed_to_traveller', 'in_transit', 'delivered', 'disputed'))
$$;
revoke all on function public.calls_open(uuid) from public, anon, authenticated;
grant execute on function public.calls_open(uuid) to authenticated;

-- Clears the "is calling you" notifications of a call.
create or replace function public.clear_call_rings(p_call_id uuid)
returns void language sql security definer set search_path = public
as $$ delete from public.notifications where type = 'call' and link like '/call/' || p_call_id::text || '%' $$;
revoke all on function public.clear_call_rings(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- actions
create or replace function public.start_call(p_request_id uuid)
returns uuid language plpgsql security definer set search_path = public
as $function$
declare v_me uuid := auth.uid(); v_p record; v_id uuid;
begin
  if v_me is null then raise exception 'Please sign in again'; end if;
  select * into v_p from public.call_party(p_request_id, v_me);
  if v_p.other_user is null then raise exception 'Request not found'; end if;
  if not public.calls_open(p_request_id) then raise exception 'Calls open once the payment is confirmed'; end if;

  -- Calls nobody finished properly (closed app, lost signal) stop blocking new ones.
  update public.calls set status = case when status = 'ringing' then 'missed' else 'ended' end, ended_at = now()
   where request_id = p_request_id and status in ('ringing', 'active')
     and ((status = 'ringing' and created_at < now() - interval '45 seconds')
       or (status = 'active' and answered_at < now() - interval '3 hours'));
  if exists (select 1 from public.calls where request_id = p_request_id and status in ('ringing', 'active')) then
    raise exception 'A call on this request is already going';
  end if;

  insert into public.calls (request_id, caller_id, callee_id) values (p_request_id, v_me, v_p.other_user)
  returning id into v_id;
  perform public.notify(v_p.other_user, 'call', v_p.my_name || ' is calling you', 'Tap to answer.', '/call/' || v_id, p_request_id);
  return v_id;
end;
$function$;

-- The caller's app asks for another ring every few seconds (a fresh alert on a locked phone).
create or replace function public.ring_call(p_call_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $function$
declare v_c public.calls%rowtype; v_p record;
begin
  select * into v_c from public.calls where id = p_call_id for update;
  if not found or v_c.caller_id is distinct from auth.uid() then raise exception 'Call not found'; end if;
  if v_c.status <> 'ringing' or v_c.ring_count >= 5 or v_c.created_at < now() - interval '40 seconds' then return false; end if;
  select * into v_p from public.call_party(v_c.request_id, v_c.caller_id);
  perform public.clear_call_rings(p_call_id);
  update public.calls set ring_count = ring_count + 1 where id = p_call_id;
  perform public.notify(v_c.callee_id, 'call', v_p.my_name || ' is calling you', 'Tap to answer.',
                        '/call/' || p_call_id || '?r=' || (v_c.ring_count + 1), v_c.request_id);
  return true;
end;
$function$;

create or replace function public.answer_call(p_call_id uuid)
returns void language plpgsql security definer set search_path = public
as $function$
declare v_c public.calls%rowtype;
begin
  select * into v_c from public.calls where id = p_call_id for update;
  if not found or v_c.callee_id is distinct from auth.uid() then raise exception 'Call not found'; end if;
  if v_c.status <> 'ringing' then raise exception 'This call has ended'; end if;
  update public.calls set status = 'active', answered_at = now() where id = p_call_id;
  perform public.clear_call_rings(p_call_id);
end;
$function$;

-- Hang up, decline, give up ringing, or report that the connection failed.
create or replace function public.end_call(p_call_id uuid, p_failed boolean default false)
returns text language plpgsql security definer set search_path = public
as $function$
declare v_c public.calls%rowtype; v_me uuid := auth.uid(); v_status text; v_p record;
begin
  select * into v_c from public.calls where id = p_call_id for update;
  if not found or v_me not in (v_c.caller_id, v_c.callee_id) then raise exception 'Call not found'; end if;
  if v_c.status not in ('ringing', 'active') then return v_c.status; end if;

  v_status := case
    when p_failed then 'failed'
    when v_c.status = 'active' then 'ended'
    when v_me = v_c.callee_id then 'declined'
    else 'missed' end;
  update public.calls set status = v_status, ended_at = now() where id = p_call_id;
  perform public.clear_call_rings(p_call_id);

  if v_status = 'missed' then
    -- Seen from the caller's side: my_name is the caller, other_link is the page the callee opens.
    select * into v_p from public.call_party(v_c.request_id, v_c.caller_id);
    perform public.notify(v_c.callee_id, 'call_missed', 'Missed call from ' || v_p.my_name,
                          'Open the chat to call back.', v_p.other_link || '?chat=1', v_c.request_id);
  end if;
  return v_status;
end;
$function$;

revoke all on function public.start_call(uuid) from public, anon;
revoke all on function public.ring_call(uuid) from public, anon;
revoke all on function public.answer_call(uuid) from public, anon;
revoke all on function public.end_call(uuid, boolean) from public, anon;
grant execute on function public.start_call(uuid) to authenticated;
grant execute on function public.ring_call(uuid) to authenticated;
grant execute on function public.answer_call(uuid) to authenticated;
grant execute on function public.end_call(uuid, boolean) to authenticated;

-- What the app needs to show a call: the other person's first name and where this person opens the request.
create or replace function public.call_info(p_call_id uuid)
returns table (other_name text, request_id uuid, my_link text, status text, created_at timestamptz, i_am_caller boolean)
language plpgsql stable security definer set search_path = public
as $function$
declare v_c public.calls%rowtype; v_me uuid := auth.uid(); v_mine record; v_theirs record;
begin
  select * into v_c from public.calls c where c.id = p_call_id;
  if not found or v_me not in (v_c.caller_id, v_c.callee_id) then return; end if;
  select * into v_mine from public.call_party(v_c.request_id, v_me);
  select * into v_theirs from public.call_party(v_c.request_id, v_mine.other_user);
  return query select v_mine.other_name, v_c.request_id, v_theirs.other_link, v_c.status, v_c.created_at, v_c.caller_id = v_me;
end;
$function$;
revoke all on function public.call_info(uuid) from public, anon;
grant execute on function public.call_info(uuid) to authenticated;

-- Setup messages are only useful for a minute; keep the table small.
create or replace function public.purge_call_signals()
returns void language sql security definer set search_path = public
as $$ delete from public.call_signals where created_at < now() - interval '1 day' $$;
revoke all on function public.purge_call_signals() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'eban-purge-call-signals';
    perform cron.schedule('eban-purge-call-signals', '17 3 * * *', 'select public.purge_call_signals()');
  end if;
end $$;
