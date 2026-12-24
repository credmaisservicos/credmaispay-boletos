CREATE OR REPLACE FUNCTION private.network_units() RETURNS TABLE(store_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.id from (select private.network_root_id() as id) root
  join public.stores s on s.id = root.id or s.parent_store_id = root.id
  where s.active
$$;
