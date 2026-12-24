CREATE OR REPLACE FUNCTION private.bulk_import_access(p_kind text, p_writing boolean DEFAULT true) RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id());
begin
  if (select auth.uid()) is null or v_store is null or private.store_can(
      case p_kind when 'customers' then 'clientes_importar' when 'products' then 'produtos_importar' end) is not true
    or (p_writing and p_kind='customers' and coalesce(public.store_billing_block(v_store),true)) then
    raise exception 'store import access required' using errcode='42501';
  end if;
  return v_store;
end;
$$;
