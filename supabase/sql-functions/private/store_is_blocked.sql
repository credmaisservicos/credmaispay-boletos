CREATE OR REPLACE FUNCTION private.store_is_blocked(p_store_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists(select 1 from private.store_setup_blocks b where b.store_id=p_store_id);
$$;
