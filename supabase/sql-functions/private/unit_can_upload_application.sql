CREATE OR REPLACE FUNCTION private.unit_can_upload_application(p_store text, p_application text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select private.unit_application_open(p_store, p_application))
    and ((select private.unit_can(p_store, 'propostas_complementar')) or (
      (select private.unit_can(p_store, 'propostas_criar')) and exists (select 1 from public.applications a
        where a.id::text = p_application and a.store_id::text = p_store and a.status = 'draft' and a.created_by = (select auth.uid()))))
$$;
