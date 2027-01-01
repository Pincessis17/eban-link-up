-- To get the $5 for a wasted trip, the traveler adds a photo of the problem when they refuse a parcel (no agent) at the drop-off.
alter table public.request_evidence drop constraint request_evidence_kind_check;
alter table public.request_evidence add constraint request_evidence_kind_check check (kind in
  ('payment_proof', 'handover_photo', 'delivery_photo', 'check_inside', 'check_items', 'check_sealed', 'arrival_photo', 'item_photo', 'refusal_photo'));

do $do$
declare v_def text; v_old text; v_new text;
begin
  v_def := pg_get_functiondef('public.add_request_evidence(uuid,text,text,text)'::regprocedure);
  v_old := '  elsif p_kind = ''delivery_photo'' then';
  v_new := '  elsif p_kind = ''refusal_photo'' then
    if auth.uid() is distinct from v_trav then raise exception ''Only the traveler can add this photo''; end if;
    if r.handover_mode <> ''direct'' or r.status not in (''paid'', ''dropped_off'') then raise exception ''This photo can be added at the drop-off''; end if;
    if (select count(*) from public.request_evidence where request_id = p_request and kind = ''refusal_photo'') >= 10 then raise exception ''You can add up to 10 photos''; end if;
' || v_old;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then raise exception 'add_request_evidence has changed: check it by hand'; end if;
  execute replace(v_def, v_old, v_new);

  v_def := pg_get_functiondef('public.traveler_withdraw(uuid,text,text)'::regprocedure);
  v_old := '    raise exception ''Say what was wrong with the parcel'';
  end if;
';
  v_new := v_old || '  if v_met and not public.has_evidence(v_req.id, ''refusal_photo'') then
    raise exception ''Add a photo of the problem first'';
  end if;
';
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then raise exception 'traveler_withdraw has changed: check it by hand'; end if;
  execute replace(v_def, v_old, v_new);
end $do$;
