CREATE OR REPLACE FUNCTION private.crm_can_customer(p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.customers c where c.id = p_id and private.crm_can_manage(c.store_id)
    and ((select private.operator_can('credit')) or (select private.store_sees_all())
      or c.created_by = (select auth.uid()) or exists (select 1 from public.applications a
        where a.customer_id = c.id and a.store_id = c.store_id and a.created_by = (select auth.uid()))));
$$;
