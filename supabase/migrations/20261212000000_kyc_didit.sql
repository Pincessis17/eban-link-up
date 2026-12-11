-- Automatic identity checks with Didit (passport or national ID card + live face check).
--  * The app asks the "kyc-start" Edge Function for a Didit link; the person scans their document
--    and does the face check on Didit's page; Didit tells the "kyc-webhook" Edge Function the result.
--  * Results are written into the same id_documents / identity_checks tables the manual checks use,
--    so every existing rule keeps working (travelers can only claim once approved, the profile badge,
--    the admin review pages, notifications).
--  * Only a passport or a national identity card is accepted. Anything else is declined.
--  * Approved only when the name on the document matches the EBAN profile; otherwise it goes to an
--    admin to review. "In Review" from Didit also goes to an admin.
--  * EBAN keeps only the result, the document type and the issuing country. The document photos and
--    the face video stay with Didit.
-- Safe to run more than once.

create table if not exists public.kyc_sessions (
  session_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'Not Started',
  document_type text,
  issuing_country text,
  reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists kyc_sessions_user_idx on public.kyc_sessions (user_id, created_at desc);
alter table public.kyc_sessions enable row level security;
revoke all on public.kyc_sessions from anon, authenticated;
drop policy if exists kyc_sessions_own on public.kyc_sessions;
create policy kyc_sessions_own on public.kyc_sessions for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());
grant select on public.kyc_sessions to authenticated;

-- Called by kyc-start (service role) before it asks Didit for a link: limits attempts (each costs money).
create or replace function public.kyc_can_start(p_user uuid)
returns text language sql stable security definer set search_path = public
as $$
  select case
    when exists (select 1 from public.id_documents where user_id = p_user and status = 'approved')
     and exists (select 1 from public.identity_checks where user_id = p_user and status = 'approved') then 'verified'
    when exists (select 1 from public.id_documents where user_id = p_user and status = 'pending') then 'in_review'
    when (select count(*) from public.kyc_sessions where user_id = p_user and created_at > now() - interval '24 hours') >= 3 then 'too_many'
    else 'ok' end
$$;

create or replace function public.kyc_record_session(p_session text, p_user uuid)
returns void language sql security definer set search_path = public
as $$ insert into public.kyc_sessions (session_id, user_id) values (p_session, p_user) on conflict do nothing $$;

-- Called by kyc-webhook (service role) with the result it fetched from Didit's API.
create or replace function public.kyc_apply_result(
  p_session text, p_status text, p_doc_type text default null, p_country text default null,
  p_doc_name text default null, p_reason text default null)
returns text language plpgsql security definer set search_path = public
as $function$
declare
  v_s public.kyc_sessions%rowtype;
  v_kind text;            -- 'Passport' | 'National ID' | null
  v_profile_name text;
  v_result text;          -- approved | pending | rejected | none
  v_note text;
  v_ref text := 'didit:' || p_session;
  a text[]; b text[];
begin
  select * into v_s from public.kyc_sessions where session_id = p_session for update;
  if not found then return 'unknown_session'; end if;

  v_kind := case
    when p_doc_type ilike '%passport%' then 'Passport'
    when p_doc_type ilike '%identity%' or p_doc_type ilike '%id card%' or p_doc_type ilike '%national%' then 'National ID'
    else null end;

  v_result := case p_status
    when 'Approved' then 'approved'
    when 'In Review' then 'pending'
    when 'Declined' then 'rejected'
    else 'none' end;
  v_note := nullif(left(coalesce(p_reason, ''), 300), '');

  if v_result in ('approved', 'pending') and v_kind is null then
    v_result := 'rejected';
    v_note := 'Only a passport or a national ID card is accepted. Please try again with one of those.';
  end if;

  -- The name on the document must match the name on the EBAN profile (at least one shared name).
  if v_result = 'approved' then
    select full_name into v_profile_name from public.profiles where id = v_s.user_id;
    a := regexp_split_to_array(lower(unaccent_safe(coalesce(v_profile_name, ''))), '[^a-z]+');
    b := regexp_split_to_array(lower(unaccent_safe(coalesce(p_doc_name, ''))), '[^a-z]+');
    if p_doc_name is null or not exists (
      select 1 from unnest(a) x join unnest(b) y on x = y where length(x) >= 2) then
      v_result := 'pending';
      v_note := 'Checked automatically, but the name on the document doesn''t match the EBAN profile name. Please compare them.';
    else
      v_note := 'Checked automatically by Didit.';
    end if;
  elsif v_result = 'pending' then
    v_note := coalesce(v_note, 'Didit asked for a person to check this one.');
  end if;

  update public.kyc_sessions
     set status = p_status, document_type = coalesce(v_kind, left(p_doc_type, 60)), issuing_country = left(p_country, 60),
         reason = v_note, decided_at = case when v_result = 'none' then decided_at else now() end
   where session_id = p_session;
  if v_result = 'none' then return 'ignored'; end if;

  -- One row per Didit session in each table (no files are held by EBAN, so mark them as already removed).
  if exists (select 1 from public.id_documents where document_url = v_ref) then
    update public.id_documents set status = v_result, reviewer_note = v_note,
           reviewed_at = case when v_result = 'pending' then null else now() end
     where document_url = v_ref and status is distinct from v_result;
    update public.identity_checks set status = v_result, reviewer_note = v_note,
           reviewed_at = case when v_result = 'pending' then null else now() end
     where video_path = v_ref and status is distinct from v_result;
  else
    -- A new automatic check replaces any manual check still waiting.
    update public.id_documents set status = 'rejected', reviewer_note = 'Replaced by an automatic check', reviewed_at = now()
     where user_id = v_s.user_id and status = 'pending';
    update public.identity_checks set status = 'rejected', reviewer_note = 'Replaced by an automatic check', reviewed_at = now()
     where user_id = v_s.user_id and status = 'pending';
    insert into public.id_documents (user_id, document_url, id_document_type, status, reviewer_note, reviewed_at, file_deleted_at)
    values (v_s.user_id, v_ref, coalesce(v_kind, 'Other'), v_result, v_note,
            case when v_result = 'pending' then null else now() end, now());
    insert into public.identity_checks (user_id, video_path, mime, status, reviewer_note, reviewed_at, file_deleted_at)
    values (v_s.user_id, v_ref, 'didit', v_result, v_note,
            case when v_result = 'pending' then null else now() end, now());
  end if;

  -- Keep the traveler gate in step (never undo an earlier approval because a new attempt failed).
  if v_result = 'approved' then
    update public.traveller_profiles set verification_status = 'approved' where user_id = v_s.user_id;
    perform public.notify(v_s.user_id, 'check_approved', 'You''re verified',
      'Your ' || lower(v_kind) || ' and face check passed. You can now use everything on EBAN.', '/profile', null);
  elsif v_result = 'rejected' then
    if not exists (select 1 from public.id_documents where user_id = v_s.user_id and status = 'approved' and document_url <> v_ref) then
      update public.traveller_profiles set verification_status = 'rejected' where user_id = v_s.user_id and verification_status <> 'approved';
    end if;
    perform public.notify(v_s.user_id, 'check_rejected', 'Your ID check didn''t pass',
      coalesce(v_note, 'Please try again in good light, with your whole passport or ID card in view.'), '/verify', null);
  else
    perform public.notify(v_s.user_id, 'check_pending', 'Your ID check is with our team',
      'A person at EBAN will finish checking it. You''ll get a notification when it''s done.', '/profile', null);
  end if;
  return v_result;
end;
$function$;

-- Accents off before comparing names (José = Jose). Uses the unaccent extension when it's installed.
create or replace function public.unaccent_safe(p text)
returns text language plpgsql immutable
as $$
begin
  return translate(p,
    'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÇçÑñÝýÿ',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnYyy');
end;
$$;

revoke all on function public.kyc_can_start(uuid) from public, anon, authenticated;
revoke all on function public.kyc_record_session(text, uuid) from public, anon, authenticated;
revoke all on function public.kyc_apply_result(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.kyc_can_start(uuid) to service_role;
grant execute on function public.kyc_record_session(text, uuid) to service_role;
grant execute on function public.kyc_apply_result(text, text, text, text, text, text) to service_role;
