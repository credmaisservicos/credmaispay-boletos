CREATE OR REPLACE FUNCTION private.store_module_access(p_capability text) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.store_can(p_capability)) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  return v_store;
end;
$$;
