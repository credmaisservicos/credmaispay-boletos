CREATE OR REPLACE FUNCTION private.can_see_application(p_application_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((
    select (select private.is_operator())
      or (a.store_id = (select private.current_store_id())
        and ((select private.store_sees_all()) or a.created_by = (select auth.uid())))
    from public.applications a where a.id = p_application_id), false)
$$;
