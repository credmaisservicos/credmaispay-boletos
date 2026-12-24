CREATE OR REPLACE FUNCTION private.pre_application_visible(p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.pre_applications f
    where f.id = p_id and f.store_id = (select private.current_store_id())
      and (select private.store_can('propostas_ler'))
      and ((select private.store_sees_all()) or f.assigned_staff_id = (select auth.uid())))
$$;
