CREATE OR REPLACE FUNCTION public.manage_customer_registration(p_id uuid, p_action text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_editar')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  perform private.manage_customer_registration(p_id, p_action);
end; $$;
