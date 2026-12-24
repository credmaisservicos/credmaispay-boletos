CREATE OR REPLACE FUNCTION private.product_event_store_role(p_store uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select u.role::text from private.active_unit() u where u.store_id=p_store and u.role in ('store_admin','store_staff');
$$;
