CREATE OR REPLACE FUNCTION private.administered_units() RETURNS TABLE(store_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select u.store_id from private.account_store_units(null) u
  join public.stores s on s.id = u.store_id and s.active
  where u.role = 'store_admin'
$$;
