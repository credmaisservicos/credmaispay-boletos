CREATE OR REPLACE FUNCTION public.my_store_network() RETURNS TABLE(store_id uuid, name text, city text, state text, is_head_office boolean, active boolean, neighborhood text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.id, s.name, s.city, s.state, s.id = root.id, s.active, s.neighborhood
  from (select private.network_root_id() as id) root
  join public.stores s on s.id = root.id or s.parent_store_id = root.id
  order by (s.id = root.id) desc, s.name, s.id
$$;
