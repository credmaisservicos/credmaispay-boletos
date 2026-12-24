CREATE OR REPLACE FUNCTION public.save_customer_registration(p_id uuid, p_store_id uuid, p_data jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_editar')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  return private.save_customer_registration(p_id, p_store_id, p_data);
end; $$;
