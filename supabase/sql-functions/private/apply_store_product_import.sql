CREATE OR REPLACE FUNCTION private.apply_store_product_import(p_job_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid());
begin
  if v_actor is null or v_store is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  return private.apply_store_product_import_for_unit(v_store,v_actor,p_job_id);
end;
$$;
