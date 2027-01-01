-- No agent: one photo for every item, however many items there are. 200 is only a guard against abuse.
-- With an EBAN agent it stays at 3 photos of the whole parcel.
do $do$
declare v_def text := pg_get_functiondef('public.add_request_evidence(uuid,text,text,text)'::regprocedure);
        v_old text := 'case when r.handover_mode = ''direct'' then 8 else 3 end';
begin
  if position(v_old in v_def) = 0 then raise exception 'add_request_evidence has changed: check it by hand'; end if;
  execute replace(v_def, v_old, 'case when r.handover_mode = ''direct'' then 200 else 3 end');
end $do$;
