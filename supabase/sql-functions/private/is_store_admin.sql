CREATE OR REPLACE FUNCTION private.is_store_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select u.role = 'store_admin' from private.active_unit() u limit 1), false)
$$;
