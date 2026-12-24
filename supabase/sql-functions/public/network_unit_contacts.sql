CREATE OR REPLACE FUNCTION public.network_unit_contacts() RETURNS TABLE(store_id uuid, name text, neighborhood text, city text, state text, is_head_office boolean, phone text, email text, whatsapp text, address text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.id, s.name, s.neighborhood, s.city, s.state, s.parent_store_id is null, s.phone, s.email, s.whatsapp,
    nullif(concat_ws(', ', nullif(concat_ws(' ', s.address_line, s.address_number), ''), s.neighborhood,
      nullif(concat_ws('/', s.city, s.state), '')), '')
  from public.stores s join private.network_units() u on u.store_id = s.id
  order by s.parent_store_id is not null, s.name, s.id
$$;
