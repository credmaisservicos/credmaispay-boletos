CREATE OR REPLACE FUNCTION public.add_application_note(p_application_id uuid, p_body text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if v_store is null then raise exception 'application not found' using errcode = '22023'; end if;
  if p_body is null or length(trim(p_body)) not between 1 and 2000 then raise exception 'invalid note' using errcode = '22023'; end if;
  insert into public.application_notes (application_id, store_id, author_id, body) values (p_application_id, v_store, (select auth.uid()), trim(p_body)) returning id into v_id;
  return v_id;
end; $$;
