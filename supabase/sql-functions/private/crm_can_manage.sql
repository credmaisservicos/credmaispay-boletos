CREATE OR REPLACE FUNCTION private.crm_can_manage(p_store uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select auth.uid()) is not null and (
    (p_store = (select private.current_store_id()) and (select private.store_can('vender')))
    or (select private.operator_can('credit')));
$$;
