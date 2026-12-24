CREATE OR REPLACE FUNCTION public.update_customer_reference(p_id uuid, p_customer_id uuid, p_name text, p_phone text, p_relation text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_editar')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  perform private.update_customer_reference(p_id, p_customer_id, p_name, p_phone, p_relation);
end; $$;
