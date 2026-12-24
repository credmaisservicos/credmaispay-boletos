CREATE OR REPLACE FUNCTION private.store_repurchase_unit() RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := private.store_module_access('clientes_ler');
begin
  if not exists(select 1 from public.stores where id=v_store and active) or public.store_billing_block(v_store) then
    raise exception 'store access required' using errcode='42501';
  end if;
  return v_store;
end;
$$;
