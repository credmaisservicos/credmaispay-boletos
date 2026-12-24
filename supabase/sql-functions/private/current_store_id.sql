CREATE OR REPLACE FUNCTION private.current_store_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select u.store_id from private.active_unit() u limit 1
$$;
