CREATE OR REPLACE FUNCTION private.customer_transfer_matrix() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select m.id from public.stores s join public.stores m on m.id=s.parent_store_id and m.active
  where s.id=(select private.current_store_id()) and s.active and m.id=(select private.network_root_id())
    and (select private.store_can('clientes_editar'));
$$;
