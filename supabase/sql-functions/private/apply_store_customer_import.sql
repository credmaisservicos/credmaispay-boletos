CREATE OR REPLACE FUNCTION private.apply_store_customer_import(p_job_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_can_read boolean;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_importar'))
    or coalesce(public.store_billing_block(v_store),true) then raise exception 'customer import access required' using errcode='42501'; end if;
  v_can_read:=private.store_can('clientes_ler');
  return private.apply_store_customer_import_for_unit(v_store,v_actor,p_job_id,
    v_can_read,private.store_sees_all(),v_can_read and private.store_can('clientes_editar'));
end;
$$;
