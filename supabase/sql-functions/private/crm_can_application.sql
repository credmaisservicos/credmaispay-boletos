CREATE OR REPLACE FUNCTION private.crm_can_application(p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.applications a where a.id = p_id and private.crm_can_manage(a.store_id)
    and ((select private.operator_can('credit')) or (select private.store_sees_all()) or a.created_by = (select auth.uid())));
$$;
